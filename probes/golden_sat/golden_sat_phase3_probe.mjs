#!/usr/bin/env node
/**
 * Golden Satisfiability (phi-SAT) Phase 3 Probe & Hard Benchmark Suite
 *
 * Implements Part 4 Recommendations from `golden_satisfiability_extended_study.md`:
 *  - P4.1: Pure Golden Boolean Logic (B_phi) Telemetry & Band Scoring
 *          (L_7~ = {0,3,5,8,10,13}, KLEENE3 threshold projection, 1-add GLOAT16_UNIFORM_252
 *           conjunction gloatMul & Goguen implication in conflict scoring & band telemetry)
 *  - P4.2: Exact Base-phi sub252 Inverse-Temperature & Adaptive Dynamic Clause/Pair Weighting
 *          (PAWS_GLOAT252: beta_phi = beta_nat * 252 / ln(phi) ~ 523.7 * beta_nat, zero floats!)
 *  - P4.3: Next-Gen Conflict-Directed QCSP (`ConflictDirectedQCSP` on GoldenQCSPSolverCPU +
 *          GoldenProcessRunner hybrid) & Pure-Integer Golden-Band CDCL (`BandCDCL_Gloat252`
 *          with 2WL, 1-UIP, pure-integer GLOAT252 VSIDS, Golden-Band prefix checking, restarts)
 *
 * Hard Benchmark Families:
 *  A: Critical Uniform Random 3-SAT at Phase Transition (alpha = 4.26, N = 55, 89, 120)
 *  B: Deceptive Frustrated 3-XOR / Balanced-Parity + Asymmetric 3-SAT Trap (N = 55, 89, 120, zero 2-clauses)
 *  C: Tight Critical Multi-Valued CSPs at Phase Transition (N = 34, 55, 89, 120; C = 13, 21;
 *     mean degree 5.0, tightness p2 = 0.45, deceptive lower-shell priors) + 20x13 QCSP Runner Check
 *  D: Embedded Deep UNSAT Cores (PHP_4^5 20 vars/81 clauses & 6-node Tseitin Parity UNSAT in B_3/B_4 inside N = 89, 144)
 */

import { performance } from 'node:perf_hooks';
import { PHI, LOG_PHI } from '../../codec/GoldenLogBridge.js';
import {
  GLOAT16_UNIFORM_252,
  encodeGloat,
  gloatOne,
  gloatMul,
  phiPlusQ16
} from '../../codec/GoldenGloat.js';
import {
  QCSP_BIAS_CLAMP_FIB10,
  GoldenQCSPSolverCPU,
  encodePairKey24,
  encodePairKey32,
  upsertGeneralHashEntryJS,
  upsertExtendedHashEntryJS,
  lookupGeneralHashBiasJS,
  lookupExtendedHashBiasJS
} from '../../deep_learning/GoldenQCSPSolver.js';
import {
  KLEENE3,
  defineGoldenProcess,
  GoldenProcessRunner,
  evaluateProcessCspCollision
} from '../../deep_learning/GoldenProcessSpec.js';

// ---------------------------------------------------------------------------
// Deterministic Mulberry32 PRNG (Strict modulo rule: if (n <= 1) return 0; return this.nextU32() % n;)
// ---------------------------------------------------------------------------
function makeRng(seed) {
  let state = seed >>> 0;
  return {
    nextU32() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (t ^ (t >>> 14)) >>> 0;
    },
    nextInt(n) {
      if (n <= 1) return 0;
      return this.nextU32() % n;
    },
    nextPermille() {
      return this.nextU32() % 1000;
    },
    nextFloat() {
      return this.nextU32() / 4294967296;
    }
  };
}

// ---------------------------------------------------------------------------
// Pure-Integer Numerak Constants & Precomputed Sub-Rung LUTs (Zero Float Hot Path)
// ---------------------------------------------------------------------------
const FIBS = [0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];
const FIB_LADDER = new Int32Array([1, 2, 3, 5, 8, 13, 21, 34, 55]);
const FIB_RESTARTS = new Int32Array([1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610]);

const GCFG = GLOAT16_UNIFORM_252;
const GLOAT_ONE = gloatOne(GCFG); // 16384 = 0x4000

// Exact base-phi sub252 inverse-temperature scale: 252 / ln(phi) = 523.6797...
const SUB252_PER_NAT = Math.round(252 / LOG_PHI); // 524
const BETA_2_5_SUB252 = Math.round(2.5 * 252 / LOG_PHI); // 1309
const BETA_2_0_SUB252 = Math.round(2.0 * 252 / LOG_PHI); // 1047
const BETA_1_5_SUB252 = Math.round(1.5 * 252 / LOG_PHI); // 786

// Pure-integer GLOAT252 exponential Q12 LUT: floor(4096 * phi^(-d/252)) for d in [0..4095]
const GLOAT252_EXP_Q12 = (() => {
  const tbl = new Int32Array(4096);
  for (let d = 0; d < 4096; d++) {
    tbl[d] = Math.max(1, Math.round(4096 * Math.pow(PHI, -d / 252))) | 0;
  }
  return tbl;
})();

// Pure-integer Gaussian log-addition LUT in sub252 units using Numerak's phiPlusQ16:
// PHI_PLUS_SUB252[d] = round(log_phi(1 + phi^(-d/252)) * 252)
const PHI_PLUS_SUB252 = (() => {
  const tbl = new Int32Array(2048);
  for (let d = 0; d < 2048; d++) {
    const xQ16 = Math.round((d * 65536) / 252);
    const outQ16 = phiPlusQ16(xQ16);
    tbl[d] = ((outQ16 * 252 + 32768) >> 16) | 0;
  }
  return tbl;
})();

// ---------------------------------------------------------------------------
// P4.1: Pure Golden Boolean Logic (B_phi) Telemetry & Band Scoring
// ---------------------------------------------------------------------------
const L7_VALUES = new Int32Array([0, 3, 5, 8, 10, 13]);
const L7_GLOAT_CODES = new Int32Array([
  0,
  encodeGloat(3 / 13, GCFG),  // 15616 (-768)
  encodeGloat(5 / 13, GCFG),  // 15884 (-500)
  encodeGloat(8 / 13, GCFG),  // 16130 (-254)
  encodeGloat(10 / 13, GCFG), // 16247 (-137)
  GLOAT_ONE                   // 16384 (0)
]);

/** Map integer fraction sat/total -> L_7~ index 0..5 without floats. */
function mapFractionToL7Idx(sat, total) {
  if (total <= 0 || sat >= total) return 5;
  if (sat <= 0) return 0;
  const num13 = sat * 13;
  if (num13 < 4 * total) return 1;  // 3
  if (num13 < 6 * total) return 2;  // 5
  if (num13 < 9 * total) return 3;  // 8
  return 4;                         // 10
}

/** Project L_7~ value {0,3,5,8,10,13} onto Numerak KLEENE3 strict outer homomorphism. */
function projectL7ToKleene3(l7Val) {
  if (l7Val < 5) return KLEENE3.REFUTED;
  if (l7Val > 8) return KLEENE3.CONFIRMED;
  return KLEENE3.INCONCLUSIVE;
}

/** Pure-integer 1-add GLOAT16_UNIFORM_252 conjunction. */
function gloatAnd(ua, ub) {
  return gloatMul(ua, ub, GCFG);
}

/** Pure-integer Goguen residuated implication (1 integer sub). */
function gloatGoguenImp(ua, ub) {
  if (ua === 0 || ua <= ub) return GLOAT_ONE;
  if (ub === 0) return 0;
  return (GLOAT_ONE + ub - ua) | 0;
}

/** Compute B_phi band telemetry snapshot (pure integer, zero floats). */
function computeBPhiBandTelemetry(bandSat, bandTotal) {
  let conjCode = GLOAT_ONE;
  let minImp = GLOAT_ONE;
  let prevCode = GLOAT_ONE;
  let minL7 = 13;
  for (let b = 0; b < bandTotal.length; b++) {
    const tot = bandTotal[b];
    if (tot <= 0) continue;
    const idx = mapFractionToL7Idx(bandSat[b], tot);
    const l7 = L7_VALUES[idx];
    const code = L7_GLOAT_CODES[idx];
    if (l7 < minL7) minL7 = l7;
    conjCode = gloatAnd(conjCode, code);
    const imp = gloatGoguenImp(prevCode, code);
    if (imp < minImp) minImp = imp;
    prevCode = code;
  }
  const kleeneVerdict = projectL7ToKleene3(minL7);
  return {
    minL7,
    kleeneVerdict,
    conjGloatCode: conjCode,
    conjSub252: conjCode === 0 ? -16384 : conjCode - GLOAT_ONE,
    minGoguenImpCode: minImp
  };
}

function buildFibonacciBandBounds(count) {
  const bands = [];
  let start = 0;
  let fIdx = 2;
  while (start < count) {
    const width = FIBS[Math.min(fIdx, FIBS.length - 1)];
    const end = Math.min(count, start + width);
    bands.push({ bandIdx: bands.length, start, end, size: end - start });
    start = end;
    fIdx++;
  }
  return bands;
}

function buildSatAdjacency(instance) {
  const { numVars, clauses } = instance;
  const posOcc = Array.from({ length: numVars }, () => []);
  const negOcc = Array.from({ length: numVars }, () => []);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      if (lit > 0) posOcc[lit - 1].push(ci);
      else negOcc[-lit - 1].push(ci);
    }
  }
  return { posOcc, negOcc };
}

function verifySatAssignment(instance, x) {
  for (let ci = 0; ci < instance.clauses.length; ci++) {
    const cl = instance.clauses[ci];
    let ok = false;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
  }
  return true;
}

// ===========================================================================
// SAT SOLVERS (5 Variants for Hard Benchmarks A, B, D)
// ===========================================================================

// --- S1: Baseline WalkSAT ---
function solveSatWalkSAT(instance, adj, { seed = 1, maxFlips = 40000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses } = instance;
  const { posOcc, negOcc } = adj;
  const rng = makeRng(seed);

  const x = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) x[v] = rng.nextU32() & 1;

  const satCounts = new Int32Array(clauses.length);
  const unsatList = [];
  const unsatPos = new Int32Array(clauses.length).fill(-1);

  let evals = 0;
  let integerOps = 0;
  let floatOps = 0;
  let propagations = 0;

  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    let s = 0;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) s++;
      evals++;
    }
    satCounts[ci] = s;
    if (s === 0) {
      unsatPos[ci] = unsatList.length;
      unsatList.push(ci);
    }
  }

  let flips = 0;
  while (unsatList.length > 0 && flips < maxFlips) {
    const ci = unsatList[rng.nextInt(unsatList.length)];
    const cl = clauses[ci];
    let bestV = -1;
    let bestBreak = 1e9;
    let tieCount = 0;
    let freebieV = -1;
    let freebieCount = 0;

    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      const curTrueList = x[v] === 1 ? posOcc[v] : negOcc[v];
      let brk = 0;
      for (let j = 0; j < curTrueList.length; j++) {
        if (satCounts[curTrueList[j]] === 1) brk++;
        evals++;
      }
      if (brk === 0) {
        freebieCount++;
        if (rng.nextInt(freebieCount) === 0) freebieV = v;
      }
      if (brk < bestBreak) {
        bestBreak = brk;
        bestV = v;
        tieCount = 1;
      } else if (brk === bestBreak) {
        tieCount++;
        if (rng.nextInt(tieCount) === 0) bestV = v;
      }
    }

    floatOps++;
    let chosenV;
    if (freebieV !== -1) {
      chosenV = freebieV;
    } else if (rng.nextFloat() < 0.50) {
      const pickLit = cl[rng.nextInt(cl.length)];
      chosenV = (pickLit > 0 ? pickLit : -pickLit) - 1;
    } else {
      chosenV = bestV;
    }

    const oldVal = x[chosenV];
    x[chosenV] = oldVal ^ 1;
    flips++;
    integerOps++;

    const dropList = oldVal === 1 ? posOcc[chosenV] : negOcc[chosenV];
    const addList = oldVal === 1 ? negOcc[chosenV] : posOcc[chosenV];
    for (let j = 0; j < dropList.length; j++) {
      const cIdx = dropList[j];
      const nc = --satCounts[cIdx];
      if (nc === 0) {
        unsatPos[cIdx] = unsatList.length;
        unsatList.push(cIdx);
      }
    }
    for (let j = 0; j < addList.length; j++) {
      const cIdx = addList[j];
      const nc = ++satCounts[cIdx];
      if (nc === 1) {
        const pos = unsatPos[cIdx];
        const last = unsatList.pop();
        if (pos < unsatList.length) {
          unsatList[pos] = last;
          unsatPos[last] = pos;
        }
        unsatPos[cIdx] = -1;
      }
    }
  }

  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = flips + evals + propagations;
  return {
    solved: unsatList.length === 0,
    status: unsatList.length === 0 ? 'SAT' : 'TIMEOUT',
    flips,
    conflicts: flips,
    evals,
    propagations,
    integerOps,
    floatOps,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- S2: ProbSAT Float-Exp ---
function solveSatProbSATFloat(instance, adj, { seed = 1, maxFlips = 40000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses } = instance;
  const { posOcc, negOcc } = adj;
  const rng = makeRng(seed);

  const x = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) x[v] = rng.nextU32() & 1;

  const satCounts = new Int32Array(clauses.length);
  const unsatList = [];
  const unsatPos = new Int32Array(clauses.length).fill(-1);

  let evals = 0;
  let integerOps = 0;
  let floatOps = 0;

  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    let s = 0;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) s++;
      evals++;
    }
    satCounts[ci] = s;
    if (s === 0) {
      unsatPos[ci] = unsatList.length;
      unsatList.push(ci);
    }
  }

  let flips = 0;
  const wBuf = new Float64Array(8);
  const cm = 0.5;
  const cb = 2.3;

  while (unsatList.length > 0 && flips < maxFlips) {
    const ci = unsatList[rng.nextInt(unsatList.length)];
    const cl = clauses[ci];
    let wSum = 0;

    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      const curTrueList = x[v] === 1 ? posOcc[v] : negOcc[v];
      const oppTrueList = x[v] === 1 ? negOcc[v] : posOcc[v];
      let brk = 0;
      let mk = 0;
      for (let j = 0; j < curTrueList.length; j++) {
        if (satCounts[curTrueList[j]] === 1) brk++;
        evals++;
      }
      for (let j = 0; j < oppTrueList.length; j++) {
        if (satCounts[oppTrueList[j]] === 0) mk++;
        evals++;
      }
      const exponent = Math.max(-20, Math.min(20, cm * mk - cb * brk));
      const w = Math.exp(exponent);
      floatOps += 4;
      wBuf[k] = w;
      wSum += w;
    }

    let r = rng.nextFloat() * wSum;
    floatOps++;
    let pickedIdx = cl.length - 1;
    for (let k = 0; k < cl.length; k++) {
      r -= wBuf[k];
      if (r <= 0) {
        pickedIdx = k;
        break;
      }
    }
    const pickedLit = cl[pickedIdx];
    const chosenV = (pickedLit > 0 ? pickedLit : -pickedLit) - 1;

    const oldVal = x[chosenV];
    x[chosenV] = oldVal ^ 1;
    flips++;
    integerOps++;

    const dropList = oldVal === 1 ? posOcc[chosenV] : negOcc[chosenV];
    const addList = oldVal === 1 ? negOcc[chosenV] : posOcc[chosenV];
    for (let j = 0; j < dropList.length; j++) {
      const cIdx = dropList[j];
      const nc = --satCounts[cIdx];
      if (nc === 0) {
        unsatPos[cIdx] = unsatList.length;
        unsatList.push(cIdx);
      }
    }
    for (let j = 0; j < addList.length; j++) {
      const cIdx = addList[j];
      const nc = ++satCounts[cIdx];
      if (nc === 1) {
        const pos = unsatPos[cIdx];
        const last = unsatList.pop();
        if (pos < unsatList.length) {
          unsatList[pos] = last;
          unsatPos[last] = pos;
        }
        unsatPos[cIdx] = -1;
      }
    }
  }

  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = flips + evals;
  return {
    solved: unsatList.length === 0,
    status: unsatList.length === 0 ? 'SAT' : 'TIMEOUT',
    flips,
    conflicts: flips,
    evals,
    propagations: 0,
    integerOps,
    floatOps,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- S3: Pure Gloat252 SLS + Dynamic PAWS_GLOAT252 + B_phi Telemetry (Zero Floats!) ---
function solveSatPAWSGloat252(instance, adj, { seed = 1, maxFlips = 40000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses, clauseBands } = instance;
  const { posOcc, negOcc } = adj;
  const rng = makeRng(seed);

  const bands = instance.bands || buildFibonacciBandBounds(numVars);
  const numBands = bands.length;
  const clBandArr = clauseBands || new Int32Array(clauses.length);
  const bandTotal = new Int32Array(numBands);
  const bandSat = new Int32Array(numBands);

  const x = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) x[v] = rng.nextU32() & 1;

  const satCounts = new Int32Array(clauses.length);
  const unsatList = [];
  const unsatPos = new Int32Array(clauses.length).fill(-1);

  // PAWS_GLOAT252 adaptive clause weights in exact sub252 integer steps!
  // Base weight = 252 (1 Golden octave); boosted by +252 (+1 octave) or +144 on local minimum,
  // decayed by -252 down to 252 periodically.
  // PAWS_GLOAT252 adaptive clause weights in exact sub252 integer steps!
  const BASE_W_SUB252 = 252;
  const STEP_UP_SUB252 = 252;
  const MAX_W_SUB252 = 252 * 16;
  const clWeightSub252 = new Int32Array(clauses.length);
  const weightedClauses = [];
  const inWeighted = new Uint8Array(clauses.length);

  let evals = 0;
  let integerOps = 0;
  let localMinHits = 0;

  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    const b = clBandArr[ci] < numBands ? clBandArr[ci] : numBands - 1;
    bandTotal[b]++;
    clWeightSub252[ci] = BASE_W_SUB252;
    let s = 0;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) s++;
      evals++;
    }
    satCounts[ci] = s;
    if (s > 0) {
      bandSat[b]++;
    } else {
      unsatPos[ci] = unsatList.length;
      unsatList.push(ci);
    }
  }

  let flips = 0;
  const scoreSub252Buf = new Int32Array(8);
  const netGainBuf = new Int32Array(8);
  const wBufI32 = new Int32Array(8);
  const candVars = new Int32Array(8);

  // Exact base-phi calibration: beta_nat = 2.3 -> 1204 sub252 rungs per unit
  while (unsatList.length > 0 && flips < maxFlips) {
    // Pick random unsatisfied clause (classic PAWS uniform selection avoids locking onto 1 clause)
    const ci = unsatList[rng.nextInt(unsatList.length)];
    const cl = clauses[ci];
    let bestScore = -2000000000;
    let bestCount = 0;
    let maxRawScore = -2000000000;

    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      candVars[k] = v;
      const curTrueList = x[v] === 1 ? posOcc[v] : negOcc[v];
      const oppTrueList = x[v] === 1 ? negOcc[v] : posOcc[v];
      let brkW = 0;
      let mkW = 0;
      for (let j = 0; j < curTrueList.length; j++) {
        const cIdx = curTrueList[j];
        if (satCounts[cIdx] === 1) brkW = (brkW + clWeightSub252[cIdx]) | 0;
        evals++;
      }
      for (let j = 0; j < oppTrueList.length; j++) {
        const cIdx = oppTrueList[j];
        if (satCounts[cIdx] === 0) mkW = (mkW + clWeightSub252[cIdx]) | 0;
        evals++;
      }
      const netGain = (mkW - brkW) | 0;
      netGainBuf[k] = netGain;
      if (netGain > bestScore) {
        bestScore = netGain;
        bestCount = 1;
      } else if (netGain === bestScore) {
        bestCount++;
      }

      const negEnergySub252 = (mkW - (brkW << 2)) | 0;
      scoreSub252Buf[k] = negEnergySub252;
      if (negEnergySub252 > maxRawScore) maxRawScore = negEnergySub252;
      integerOps += 5;
    }

    let chosenV;
    if (bestScore > 0 || (bestScore === 0 && rng.nextPermille() < 800)) {
      let pick = rng.nextInt(bestCount);
      chosenV = candVars[0];
      for (let k = 0; k < cl.length; k++) {
        if (netGainBuf[k] === bestScore) {
          if (pick === 0) { chosenV = candVars[k]; break; }
          pick--;
        }
      }
    } else {
      // Local minimum: PAWS_GLOAT252 dynamic weighting in sub252 integer steps!
      localMinHits++;
      for (let ui = 0; ui < unsatList.length; ui++) {
        const uCi = unsatList[ui];
        if (clWeightSub252[uCi] < MAX_W_SUB252) {
          clWeightSub252[uCi] = (clWeightSub252[uCi] + STEP_UP_SUB252) | 0;
          if (!inWeighted[uCi]) {
            inWeighted[uCi] = 1;
            weightedClauses.push(uCi);
          }
        }
      }
      // Smooth decay every 5 local minima by -252 sub252 ticks
      if ((localMinHits % 5) === 0 && weightedClauses.length > 0) {
        let out = 0;
        for (let wi = 0; wi < weightedClauses.length; wi++) {
          const wCi = weightedClauses[wi];
          const nw = (clWeightSub252[wCi] - STEP_UP_SUB252) | 0;
          if (nw > BASE_W_SUB252) {
            clWeightSub252[wCi] = nw;
            weightedClauses[out++] = wCi;
          } else {
            clWeightSub252[wCi] = BASE_W_SUB252;
            inWeighted[wCi] = 0;
          }
        }
        weightedClauses.length = out;
      }

      if (rng.nextPermille() < 150) {
        chosenV = candVars[rng.nextInt(cl.length)];
      } else {
        let wSum = 0;
        for (let k = 0; k < cl.length; k++) {
          const def = (maxRawScore - scoreSub252Buf[k]) | 0;
          const idx = def < 0 ? 0 : def > 4095 ? 4095 : def;
          const w = GLOAT252_EXP_Q12[idx];
          wBufI32[k] = w;
          wSum = (wSum + w) | 0;
          integerOps += 3;
        }
        let r = rng.nextInt(wSum > 0 ? wSum : 1);
        chosenV = candVars[cl.length - 1];
        for (let k = 0; k < cl.length; k++) {
          r -= wBufI32[k];
          if (r < 0) {
            chosenV = candVars[k];
            break;
          }
        }
      }
    }

    const oldVal = x[chosenV];
    x[chosenV] = oldVal ^ 1;
    flips++;
    integerOps++;

    const dropList = oldVal === 1 ? posOcc[chosenV] : negOcc[chosenV];
    const addList = oldVal === 1 ? negOcc[chosenV] : posOcc[chosenV];
    for (let j = 0; j < dropList.length; j++) {
      const cIdx = dropList[j];
      const nc = --satCounts[cIdx];
      if (nc === 0) {
        const b = clBandArr[cIdx] < numBands ? clBandArr[cIdx] : numBands - 1;
        bandSat[b]--;
        unsatPos[cIdx] = unsatList.length;
        unsatList.push(cIdx);
      }
    }
    for (let j = 0; j < addList.length; j++) {
      const cIdx = addList[j];
      const nc = ++satCounts[cIdx];
      if (nc === 1) {
        const b = clBandArr[cIdx] < numBands ? clBandArr[cIdx] : numBands - 1;
        bandSat[b]++;
        const pos = unsatPos[cIdx];
        const last = unsatList.pop();
        if (pos < unsatList.length) {
          unsatList[pos] = last;
          unsatPos[last] = pos;
        }
        unsatPos[cIdx] = -1;
      }
    }
  }

  const bPhi = computeBPhiBandTelemetry(bandSat, bandTotal);
  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = flips + evals;
  return {
    solved: unsatList.length === 0,
    status: unsatList.length === 0 ? 'SAT' : 'TIMEOUT',
    flips,
    conflicts: localMinHits,
    evals,
    propagations: 0,
    integerOps,
    floatOps: 0,
    bPhi,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- Luby Sequence Helper ---
function luby(i) {
  let size = 1;
  let seq = 0;
  while (size < i + 1) {
    seq++;
    size = 2 * size + 1;
  }
  while (size - 1 !== i) {
    size = (size - 1) >> 1;
    seq--;
    i = i % size;
  }
  return 1 << seq;
}

// --- Core 2-Watched-Literal + 1-UIP CDCL Engine (Supports both Float VSIDS & Pure-Integer GLOAT252 VSIDS) ---
function runCDCLCore(numVars, rawClauses, {
  mode = 'gloat252', // 'float' | 'gloat252'
  maxConflicts = 25000,
  maxWallMs = 220,
  restartBase = 32,
  seed = 1
} = {}) {
  const t0 = process.hrtime.bigint();
  const maxWallNs = maxWallMs * 1e6;

  let conflicts = 0;
  let decisions = 0;
  let propagations = 0;
  let evals = 0;
  let integerOps = 0;
  let floatOps = 0;

  const assign = new Int8Array(numVars).fill(-1);
  const level = new Int32Array(numVars).fill(0);
  const reason = new Int32Array(numVars).fill(-1);
  const phase = new Uint8Array(numVars);
  const seen = new Uint8Array(numVars);

  const trail = new Int32Array(numVars);
  let trailLen = 0;
  let qHead = 0;
  const trailLim = new Int32Array(numVars + 1);
  let decisionLevel = 0;

  const watches = Array.from({ length: numVars * 2 }, () => []);
  const clauseArr = [];
  const varOccCount = new Int32Array(numVars);

  const isFloat = mode === 'float';
  const actFloat = isFloat ? new Float64Array(numVars) : null;
  let varIncFloat = 1.0;
  const varDecayFloat = 0.95;

  const actSub252 = isFloat ? null : new Int32Array(numVars).fill(-1000000);
  let bumpSub252 = 0;
  const K_DECAY_SUB252 = 28;

  const bumpVar = (v) => {
    if (isFloat) {
      actFloat[v] += varIncFloat;
      floatOps++;
      if (actFloat[v] > 1e100) {
        for (let i = 0; i < numVars; i++) actFloat[i] *= 1e-100;
        varIncFloat *= 1e-100;
        floatOps += numVars + 1;
      }
    } else {
      const cur = actSub252[v];
      if (cur <= -500000) {
        actSub252[v] = bumpSub252;
        integerOps++;
      } else {
        const hi = cur >= bumpSub252 ? cur : bumpSub252;
        const lo = cur >= bumpSub252 ? bumpSub252 : cur;
        const d = hi - lo;
        actSub252[v] = (hi + PHI_PLUS_SUB252[d < 2048 ? d : 2047]) | 0;
        integerOps += 4;
      }
    }
  };

  const decayVars = () => {
    if (isFloat) {
      varIncFloat /= varDecayFloat;
      floatOps++;
    } else {
      bumpSub252 = (bumpSub252 + K_DECAY_SUB252) | 0;
      integerOps++;
      if (bumpSub252 > 8192) {
        for (let i = 0; i < numVars; i++) {
          if (actSub252[i] > -500000) actSub252[i] = (actSub252[i] - 8192) | 0;
        }
        bumpSub252 = (bumpSub252 - 8192) | 0;
        integerOps += numVars + 1;
      }
    }
  };

  const enqueue = (litIdx, rsn) => {
    const v = litIdx >>> 1;
    const val = (litIdx & 1) ^ 1;
    if (assign[v] !== -1) {
      return assign[v] === val;
    }
    assign[v] = val;
    level[v] = decisionLevel;
    reason[v] = rsn;
    trail[trailLen++] = litIdx;
    propagations++;
    return true;
  };

  for (let ci = 0; ci < rawClauses.length; ci++) {
    const raw = rawClauses[ci];
    const tmp = [];
    let taut = false;
    for (let k = 0; k < raw.length; k++) {
      const lit = raw[k];
      const v = (lit > 0 ? lit : -lit) - 1;
      const enc = (v << 1) | (lit < 0 ? 1 : 0);
      if (tmp.includes(enc ^ 1)) { taut = true; break; }
      if (!tmp.includes(enc)) {
        tmp.push(enc);
        varOccCount[v]++;
      }
    }
    if (taut) continue;
    if (tmp.length === 0) {
      const wallNs = Number(process.hrtime.bigint() - t0);
      return { status: 'UNSAT', solved: true, conflicts, decisions, propagations, evals, integerOps, floatOps, wallMs: wallNs / 1e6 };
    }
    if (tmp.length === 1) {
      if (!enqueue(tmp[0], -1)) {
        const wallNs = Number(process.hrtime.bigint() - t0);
        return { status: 'UNSAT', solved: true, conflicts, decisions, propagations, evals, integerOps, floatOps, wallMs: wallNs / 1e6 };
      }
    } else {
      const cArr = new Int32Array(tmp);
      const newIdx = clauseArr.length;
      clauseArr.push(cArr);
      watches[cArr[0]].push(newIdx);
      watches[cArr[1]].push(newIdx);
    }
  }

  for (let v = 0; v < numVars; v++) {
    const occ = varOccCount[v];
    if (isFloat) {
      actFloat[v] = occ * 1e-4;
    } else {
      actSub252[v] = occ > 0 ? (-4096 + Math.min(2000, occ * 32)) | 0 : -1000000;
    }
  }

  const rng = makeRng(seed);
  for (let v = 0; v < numVars; v++) phase[v] = rng.nextU32() & 1;

  const propagate = () => {
    while (qHead < trailLen) {
      const p = trail[qHead++];
      const falseLit = p ^ 1;
      const wList = watches[falseLit];
      let out = 0;
      const len = wList.length;
      for (let i = 0; i < len; i++) {
        const ci = wList[i];
        const cl = clauseArr[ci];
        if (cl[0] === falseLit) {
          cl[0] = cl[1];
          cl[1] = falseLit;
        }
        const l0 = cl[0];
        const v0 = l0 >>> 1;
        const a0 = assign[v0];
        evals++;
        if (a0 !== -1 && (a0 ^ (l0 & 1)) === 1) {
          wList[out++] = ci;
          continue;
        }
        let foundWatch = false;
        for (let k = 2; k < cl.length; k++) {
          const lk = cl[k];
          const vk = lk >>> 1;
          const ak = assign[vk];
          evals++;
          if (ak === -1 || (ak ^ (lk & 1)) === 1) {
            cl[1] = lk;
            cl[k] = falseLit;
            watches[lk].push(ci);
            foundWatch = true;
            break;
          }
        }
        if (foundWatch) continue;

        wList[out++] = ci;
        if (a0 === -1) {
          assign[v0] = (l0 & 1) ^ 1;
          level[v0] = decisionLevel;
          reason[v0] = ci;
          trail[trailLen++] = l0;
          propagations++;
        } else {
          for (let j = i + 1; j < len; j++) wList[out++] = wList[j];
          wList.length = out;
          return ci;
        }
      }
      wList.length = out;
    }
    return -1;
  };

  const backtrack = (targetLevel) => {
    const lim = trailLim[targetLevel];
    while (trailLen > lim) {
      const litIdx = trail[--trailLen];
      const v = litIdx >>> 1;
      phase[v] = assign[v];
      assign[v] = -1;
      reason[v] = -1;
    }
    qHead = trailLen;
    decisionLevel = targetLevel;
  };

  const analyze = (conflCi) => {
    const learnt = [-1];
    let pathC = 0;
    let p = -1;
    let index = trailLen - 1;
    let curCi = conflCi;

    while (true) {
      const cl = clauseArr[curCi];
      const startK = p === -1 ? 0 : 1;
      for (let k = startK; k < cl.length; k++) {
        const q = cl[k];
        const v = q >>> 1;
        if (!seen[v] && level[v] > 0) {
          seen[v] = 1;
          bumpVar(v);
          if (level[v] >= decisionLevel) pathC++;
          else learnt.push(q);
        }
      }
      while (!seen[trail[index] >>> 1]) index--;
      p = trail[index--];
      const pv = p >>> 1;
      seen[pv] = 0;
      pathC--;
      if (pathC <= 0) break;
      curCi = reason[pv];
    }
    learnt[0] = p ^ 1;

    for (let j = 1; j < learnt.length; j++) seen[learnt[j] >>> 1] = 0;

    let btLevel = 0;
    if (learnt.length > 1) {
      let maxIdx = 1;
      let maxLvl = level[learnt[1] >>> 1];
      for (let j = 2; j < learnt.length; j++) {
        const lvl = level[learnt[j] >>> 1];
        if (lvl > maxLvl) {
          maxLvl = lvl;
          maxIdx = j;
        }
      }
      if (maxIdx !== 1) {
        const tmp = learnt[1];
        learnt[1] = learnt[maxIdx];
        learnt[maxIdx] = tmp;
      }
      btLevel = maxLvl;
    }
    return { learnt, btLevel };
  };

  let restartIdx = 0;
  let conflictsSinceRestart = 0;
  let restartLimit = isFloat ? restartBase * luby(0) : restartBase * FIB_RESTARTS[0];

  while (true) {
    const conflCi = propagate();
    if (conflCi !== -1) {
      conflicts++;
      conflictsSinceRestart++;
      if (decisionLevel === 0) {
        const wallNs = Number(process.hrtime.bigint() - t0);
        return {
          status: 'UNSAT',
          solved: true,
          conflicts,
          decisions,
          propagations,
          evals,
          integerOps,
          floatOps,
          wallMs: wallNs / 1e6
        };
      }
      const { learnt, btLevel } = analyze(conflCi);
      decayVars();
      backtrack(btLevel);

      if (learnt.length === 1) {
        enqueue(learnt[0], -1);
      } else {
        const cArr = new Int32Array(learnt);
        const newCi = clauseArr.length;
        clauseArr.push(cArr);
        watches[cArr[0]].push(newCi);
        watches[cArr[1]].push(newCi);
        enqueue(cArr[0], newCi);
      }

      if (conflicts >= maxConflicts || ((conflicts & 63) === 0 && Number(process.hrtime.bigint() - t0) > maxWallNs)) {
        const wallNs = Number(process.hrtime.bigint() - t0);
        return {
          status: 'UNKNOWN',
          solved: false,
          conflicts,
          decisions,
          propagations,
          evals,
          integerOps,
          floatOps,
          wallMs: wallNs / 1e6
        };
      }

      if (conflictsSinceRestart >= restartLimit) {
        backtrack(0);
        conflictsSinceRestart = 0;
        restartIdx++;
        restartLimit = isFloat
          ? restartBase * luby(restartIdx)
          : restartBase * FIB_RESTARTS[Math.min(restartIdx, FIB_RESTARTS.length - 1)];
      }
    } else {
      let bestV = -1;
      if (isFloat) {
        let bestAct = -1;
        for (let v = 0; v < numVars; v++) {
          if (assign[v] === -1 && actFloat[v] > bestAct) {
            bestAct = actFloat[v];
            bestV = v;
          }
        }
        floatOps += numVars;
      } else {
        let bestAct = -2000000000;
        for (let v = 0; v < numVars; v++) {
          if (assign[v] === -1) {
            const a = actSub252[v];
            if (a > bestAct) {
              bestAct = a;
              bestV = v;
            }
          }
        }
        integerOps += numVars;
      }

      if (bestV === -1) {
        const wallNs = Number(process.hrtime.bigint() - t0);
        const x = new Uint8Array(numVars);
        for (let v = 0; v < numVars; v++) x[v] = assign[v] === 1 ? 1 : 0;
        return {
          status: 'SAT',
          solved: true,
          assignment: x,
          conflicts,
          decisions,
          propagations,
          evals,
          integerOps,
          floatOps,
          wallMs: wallNs / 1e6
        };
      }

      trailLim[decisionLevel] = trailLen;
      decisionLevel++;
      decisions++;
      const litIdx = (bestV << 1) | (phase[bestV] === 1 ? 0 : 1);
      enqueue(litIdx, -1);
    }
  }
}

// --- S4: Standard Float VSIDS CDCL (No Band Prefix Pruning) ---
function solveSatStdFloatCDCL(instance, { seed = 1, maxConflicts = 25000, maxWallMs = 220 } = {}) {
  const res = runCDCLCore(instance.numVars, instance.clauses, {
    mode: 'float',
    maxConflicts,
    maxWallMs,
    restartBase: 32,
    seed
  });
  const totalOps = res.conflicts + res.propagations + res.evals;
  return {
    ...res,
    flips: res.conflicts,
    nsPerOp: totalOps > 0 ? (res.wallMs * 1e6) / totalOps : 0
  };
}

// --- S5: Pure-Integer Golden-Band CDCL (`BandCDCL_Gloat252`, Zero Floats!) ---
function solveSatBandCDCLGloat252(instance, {
  seed = 1,
  maxConflicts = 25000,
  maxWallMs = 220,
  enablePrefixCheck = true
} = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses } = instance;
  const bands = instance.bands || buildFibonacciBandBounds(numVars);

  let prefixConflicts = 0;
  let prefixDecisions = 0;
  let prefixPropagations = 0;
  let prefixEvals = 0;
  let prefixIntOps = 0;
  let prunedAtBand = -1;
  let prunedShellVars = numVars;

  if (enablePrefixCheck) {
    const maxPrefixVars = Math.min(55, Math.floor(numVars * 0.618));
    let prevSubCount = 0;
    for (let bi = 0; bi < bands.length; bi++) {
      const limitVar = bands[bi].end;
      if (limitVar > maxPrefixVars || limitVar >= numVars) break;
      const subClauses = [];
      for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        let inside = true;
        for (let k = 0; k < cl.length; k++) {
          const v = (cl[k] > 0 ? cl[k] : -cl[k]) - 1;
          if (v >= limitVar) { inside = false; break; }
        }
        if (inside) subClauses.push(cl);
      }
      if (subClauses.length > prevSubCount && subClauses.length >= 6) {
        prevSubCount = subClauses.length;
        const pRes = runCDCLCore(limitVar, subClauses, {
          mode: 'gloat252',
          maxConflicts: 2500,
          maxWallMs: 60,
          restartBase: 16,
          seed: seed + bi * 17
        });
        prefixConflicts += pRes.conflicts;
        prefixDecisions += pRes.decisions;
        prefixPropagations += pRes.propagations;
        prefixEvals += pRes.evals;
        prefixIntOps += pRes.integerOps;
        if (pRes.status === 'UNSAT') {
          prunedAtBand = bi;
          prunedShellVars = limitVar;
          const wallNs = Number(process.hrtime.bigint() - t0);
          const totalOps = prefixConflicts + prefixPropagations + prefixEvals;
          return {
            status: 'UNSAT',
            solved: true,
            prunedAtBand,
            prunedShellVars,
            conflicts: prefixConflicts,
            flips: prefixConflicts,
            decisions: prefixDecisions,
            propagations: prefixPropagations,
            evals: prefixEvals,
            integerOps: prefixIntOps,
            floatOps: 0,
            wallMs: wallNs / 1e6,
            nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
          };
        }
      }
    }
  }

  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const remMs = Math.max(10, maxWallMs - elapsedMs);
  const fullRes = runCDCLCore(numVars, clauses, {
    mode: 'gloat252',
    maxConflicts: Math.max(1, maxConflicts - prefixConflicts),
    maxWallMs: remMs,
    restartBase: 32,
    seed
  });

  const totalWallMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const conflicts = prefixConflicts + fullRes.conflicts;
  const decisions = prefixDecisions + fullRes.decisions;
  const propagations = prefixPropagations + fullRes.propagations;
  const evals = prefixEvals + fullRes.evals;
  const integerOps = prefixIntOps + fullRes.integerOps;
  const totalOps = conflicts + propagations + evals;

  return {
    status: fullRes.status,
    solved: fullRes.solved,
    assignment: fullRes.assignment,
    prunedAtBand,
    prunedShellVars,
    conflicts,
    flips: conflicts,
    decisions,
    propagations,
    evals,
    integerOps,
    floatOps: 0,
    wallMs: totalWallMs,
    nsPerOp: totalOps > 0 ? (totalWallMs * 1e6) / totalOps : 0
  };
}

// ===========================================================================
// HARD BENCHMARK A: Critical Uniform Random 3-SAT (alpha = 4.26, N = 55, 89, 120)
// ===========================================================================
function generateUniformRandom3SAT(numVars, alpha, seed) {
  const rng = makeRng(seed);
  const m = Math.round(numVars * alpha);
  const clauses = new Array(m);
  const bands = buildFibonacciBandBounds(numVars);
  const varBand = new Int32Array(numVars);
  for (const b of bands) for (let v = b.start; v < b.end; v++) varBand[v] = b.bandIdx;
  const clauseBands = new Int32Array(m);

  for (let ci = 0; ci < m; ci++) {
    const v0 = rng.nextInt(numVars);
    let v1 = rng.nextInt(numVars);
    while (v1 === v0) v1 = rng.nextInt(numVars);
    let v2 = rng.nextInt(numVars);
    while (v2 === v0 || v2 === v1) v2 = rng.nextInt(numVars);

    const s0 = (rng.nextU32() & 1) ? 1 : -1;
    const s1 = (rng.nextU32() & 1) ? 1 : -1;
    const s2 = (rng.nextU32() & 1) ? 1 : -1;
    clauses[ci] = new Int32Array([s0 * (v0 + 1), s1 * (v1 + 1), s2 * (v2 + 1)]);
    clauseBands[ci] = Math.min(varBand[v0], varBand[v1], varBand[v2]);
  }
  return { numVars, numClauses: m, clauses, clauseBands, varBand, bands };
}

// ===========================================================================
// HARD BENCHMARK B: Deceptive Frustrated 3-XOR / Balanced-Parity + Asymmetric 3-SAT Trap
// (N = 55, 89, 120, ZERO 2-clauses!)
// ===========================================================================
function generateFrustratedXorTrap3SAT(numVars, seed) {
  const rng = makeRng(seed);
  const bands = buildFibonacciBandBounds(numVars);
  const varBand = new Int32Array(numVars);
  for (const b of bands) for (let v = b.start; v < b.end; v++) varBand[v] = b.bandIdx;

  const witness = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) witness[v] = rng.nextU32() & 1;

  const clauses = [];
  const clauseBands = [];

  // 1. Spanning Frustrated 3-XOR parity backbone (0.88 * N equations -> 3.52 * N 3-clauses)
  const numXor = Math.round(numVars * 0.88);
  for (let i = 0; i < numXor; i++) {
    const v0 = i % numVars;
    let v1 = rng.nextInt(numVars);
    while (v1 === v0) v1 = rng.nextInt(numVars);
    let v2 = rng.nextInt(numVars);
    while (v2 === v0 || v2 === v1) v2 = rng.nextInt(numVars);
    const vs = [v0, v1, v2];

    const p = witness[vs[0]] ^ witness[vs[1]] ^ witness[vs[2]];
    for (let mask = 0; mask < 8; mask++) {
      const b0 = (mask & 1);
      const b1 = (mask >> 1) & 1;
      const b2 = (mask >> 2) & 1;
      if ((b0 ^ b1 ^ b2) !== p) {
        clauses.push(new Int32Array([
          b0 ? -(vs[0] + 1) : (vs[0] + 1),
          b1 ? -(vs[1] + 1) : (vs[1] + 1),
          b2 ? -(vs[2] + 1) : (vs[2] + 1)
        ]));
        clauseBands.push(Math.min(varBand[vs[0]], varBand[vs[1]], varBand[vs[2]]));
      }
    }
  }

  // 2. Deceptive 1-true-under-witness 3-SAT traps (1.30 * N 3-clauses, zero 2-clauses!)
  // Strongly pulls unweighted WalkSAT into the deceptive (!witness) local-minimum basin!
  const numDeceptive = Math.round(numVars * 1.30);
  for (let c = 0; c < numDeceptive; c++) {
    const v0 = rng.nextInt(numVars);
    let v1 = rng.nextInt(numVars);
    while (v1 === v0) v1 = rng.nextInt(numVars);
    let v2 = rng.nextInt(numVars);
    while (v2 === v0 || v2 === v1) v2 = rng.nextInt(numVars);
    const vs = [v0, v1, v2];
    const truePos = rng.nextInt(3);
    const lits = new Int32Array(3);
    for (let k = 0; k < 3; k++) {
      const v = vs[k];
      const matchW = (k === truePos);
      const sign = matchW ? (witness[v] === 1 ? 1 : -1) : (witness[v] === 1 ? -1 : 1);
      lits[k] = sign * (v + 1);
    }
    clauses.push(lits);
    clauseBands.push(Math.min(varBand[v0], varBand[v1], varBand[v2]));
  }

  return {
    numVars,
    numClauses: clauses.length,
    clauses,
    clauseBands,
    varBand,
    bands,
    witness
  };
}

// ===========================================================================
// HARD BENCHMARK C: Tight Critical Multi-Valued CSPs at Phase Transition
// (N = 34, 55, 89, 120; C = 13, 21; mean degree 5.0; tightness p2 = 0.45;
//  DECEPTIVE weak/inverted priors on lower shell [0..trapSize-1])
// ===========================================================================
function generateCriticalDeceptiveCSP(numVars, C, seed) {
  const rng = makeRng(seed);
  const trapSize = Math.max(3, Math.round(C * 0.618)); // F_6=8 for C=13, F_7=13 for C=21
  const witness = new Int32Array(numVars);
  const unaryLadder = new Int32Array(numVars * C);

  for (let v = 0; v < numVars; v++) {
    const wVal = trapSize + rng.nextInt(C - trapSize);
    witness[v] = wVal;
    for (let c = 0; c < C; c++) {
      if (c < trapSize) {
        // DECEPTIVE decoy priors on lower shell [0..trapSize-1]
        unaryLadder[v * C + c] = 13 + ((c === (v % trapSize)) ? 8 : 0);
      } else {
        const rank = Math.min(4, Math.floor(((c - trapSize) * 4) / Math.max(1, C - trapSize)));
        unaryLadder[v * C + c] = FIB_LADDER[2 + rank] + (c === wVal ? 13 : 0); // [3,5,8,13,21] + witness +13
      }
    }
  }

  // Mean degree = 7.0 -> 3.5 * N undirected edges at critical tightness
  const edges = [];
  const edgeSet = new Set();
  const varBands = buildFibonacciBandBounds(numVars);
  const varBandOf = new Int32Array(numVars);
  for (const b of varBands) for (let v = b.start; v < b.end; v++) varBandOf[v] = b.bandIdx;

  const addEdge = (u, v) => {
    if (u === v) return;
    const a = u < v ? u : v;
    const b = u < v ? v : u;
    const k = a * numVars + b;
    if (edgeSet.has(k)) return;
    edgeSet.add(k);
    edges.push({ u: a, v: b, band: Math.min(6, varBandOf[a]) });
  };

  for (let v = 0; v < numVars - 1; v++) addEdge(v, v + 1);
  const targetEdges = Math.round(numVars * 3.5);
  while (edges.length < targetEdges) {
    addEdge(rng.nextInt(numVars), rng.nextInt(numVars));
  }

  // Critical phase transition parameters:
  // - C=13: pIn=0.36, pCross=0.58, pUpper=0.42 -> observed p2 ~= 0.47
  // - C=21: pIn=0.42, pCross=0.62, pUpper=0.62 -> observed p2 ~= 0.54
  const forbidMat = new Uint8Array(edges.length * C * C);
  const adjEdges = Array.from({ length: numVars }, () => []);
  const probIn = C <= 13 ? 360 : 420;
  const probCross = C <= 13 ? 580 : 620;
  const probUpper = C <= 13 ? 420 : 620;
  let forbidSum = 0;

  for (let ei = 0; ei < edges.length; ei++) {
    const { u, v } = edges[ei];
    adjEdges[u].push({ ei, isU: true, peer: v });
    adjEdges[v].push({ ei, isU: false, peer: u });
    const base = ei * C * C;
    for (let cu = 0; cu < C; cu++) {
      for (let cv = 0; cv < C; cv++) {
        if (cu === witness[u] && cv === witness[v]) continue;
        const inTrap = cu < trapSize && cv < trapSize;
        const crossTrap = (cu < trapSize) !== (cv < trapSize);
        const prob = inTrap ? probIn : crossTrap ? probCross : probUpper;
        if (rng.nextPermille() < prob) {
          forbidMat[base + cu * C + cv] = 1;
          forbidSum++;
        }
      }
    }
  }

  return {
    numVars,
    C,
    trapSize,
    varBands,
    varBandOf,
    edges,
    adjEdges,
    forbidMat,
    unaryLadder,
    witness
  };
}

// --- CSP V1: Unbiased Min-Conflicts Baseline ---
function solveCspMinConflicts(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, edges, adjEdges, forbidMat } = csp;
  const rng = makeRng(seed);

  const assign = new Int32Array(numVars);
  for (let v = 0; v < numVars; v++) assign[v] = rng.nextInt(C);

  let steps = 0;
  let evals = 0;
  let integerOps = 0;
  let floatOps = 0;

  const edgeViol = new Uint8Array(edges.length);
  const varConflicts = new Int32Array(numVars);
  let totalViol = 0;
  for (let ei = 0; ei < edges.length; ei++) {
    const { u, v } = edges[ei];
    const bad = forbidMat[ei * C * C + assign[u] * C + assign[v]];
    evals++;
    if (bad) {
      edgeViol[ei] = 1;
      varConflicts[u]++;
      varConflicts[v]++;
      totalViol++;
    }
  }

  while (totalViol > 0 && steps < maxSteps) {
    let v = rng.nextInt(numVars);
    for (let tries = 0; tries < 8 && varConflicts[v] === 0; tries++) v = rng.nextInt(numVars);
    if (varConflicts[v] === 0) {
      for (let u = 0; u < numVars; u++) { if (varConflicts[u] > 0) { v = u; break; } }
    }

    let bestC = assign[v];
    let bestConf = 1e9;
    let ties = 0;
    const nbrs = adjEdges[v];
    floatOps++;
    if (rng.nextFloat() < 0.18) {
      bestC = rng.nextInt(C);
    } else {
      for (let c = 0; c < C; c++) {
        let conf = 0;
        for (let j = 0; j < nbrs.length; j++) {
          const { ei, isU, peer } = nbrs[j];
          conf += forbidMat[ei * C * C + (isU ? c : assign[peer]) * C + (isU ? assign[peer] : c)];
          evals++;
        }
        if (conf < bestConf) { bestConf = conf; bestC = c; ties = 1; }
        else if (conf === bestConf) { ties++; if (rng.nextInt(ties) === 0) bestC = c; }
      }
    }

    if (bestC !== assign[v]) {
      assign[v] = bestC;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const bad = forbidMat[ei * C * C + (isU ? bestC : assign[peer]) * C + (isU ? assign[peer] : bestC)];
        const prev = edgeViol[ei];
        if (bad !== prev) {
          edgeViol[ei] = bad;
          const delta = bad - prev;
          totalViol += delta;
          varConflicts[v] += delta;
          varConflicts[peer] += delta;
        }
      }
    }
    steps++;
    integerOps++;
  }

  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = steps + evals;
  return {
    solved: totalViol === 0,
    steps,
    evals,
    propagations: 0,
    integerOps,
    floatOps,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- CSP V2: Float-Exp Golden-Band Solver ---
function solveCspFloatExpBand(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, trapSize, edges, adjEdges, forbidMat, unaryLadder } = csp;
  const rng = makeRng(seed);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;
  let floatOps = 0;

  const assign = new Int32Array(numVars);
  const probBuf = new Float64Array(C);
  for (let v = 0; v < numVars; v++) {
    let pSum = 0;
    for (let c = 0; c < C; c++) {
      const p = Math.exp(unaryLadder[v * C + c] * 0.10);
      floatOps++;
      probBuf[c] = p;
      pSum += p;
    }
    let r = rng.nextFloat() * pSum;
    floatOps++;
    let chosen = C - 1;
    for (let c = 0; c < C; c++) {
      r -= probBuf[c];
      if (r <= 0) { chosen = c; break; }
    }
    assign[v] = chosen;
  }

  const edgeViol = new Uint8Array(edges.length);
  const varConflicts = new Int32Array(numVars);
  let totalViol = 0;
  for (let ei = 0; ei < edges.length; ei++) {
    const { u, v } = edges[ei];
    const bad = forbidMat[ei * C * C + assign[u] * C + assign[v]];
    evals++;
    if (bad) {
      edgeViol[ei] = 1;
      varConflicts[u]++;
      varConflicts[v]++;
      totalViol++;
    }
  }

  const scoreBuf = new Float64Array(C);
  while (totalViol > 0 && steps < maxSteps) {
    let v = -1;
    let bestBand = 99;
    for (let tries = 0; tries < 10; tries++) {
      const cand = rng.nextInt(numVars);
      if (varConflicts[cand] > 0 && csp.varBandOf[cand] < bestBand) {
        v = cand;
        bestBand = csp.varBandOf[cand];
      }
    }
    if (v === -1) {
      for (let u = 0; u < numVars; u++) { if (varConflicts[u] > 0) { v = u; break; } }
    }

    const nbrs = adjEdges[v];
    let pSum = 0;
    let minConf = 1e9;
    let minC = assign[v];
    // Search upper band [trapSize..C-1] primarily, widen to full [0..C-1] if minConf > 0
    for (let c = 0; c < C; c++) {
      let conf = 0;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        conf += forbidMat[ei * C * C + (isU ? c : assign[peer]) * C + (isU ? assign[peer] : c)];
        evals++;
      }
      if (conf < minConf) { minConf = conf; minC = c; }
      const bandPenalty = c < trapSize ? 1.2 : 0.0;
      const energy = conf * 2.5 + bandPenalty - unaryLadder[v * C + c] * 0.04;
      const w = Math.exp(-Math.min(20, Math.max(-20, energy)));
      floatOps += 3;
      scoreBuf[c] = w;
      pSum += w;
    }

    let chosen;
    if (minConf === 0 && rng.nextFloat() < 0.78) {
      chosen = minC;
      floatOps++;
    } else if (minConf > 0 && rng.nextFloat() < 0.16) {
      chosen = rng.nextInt(C);
      floatOps++;
      propagations++;
    } else {
      let r = rng.nextFloat() * pSum;
      floatOps++;
      chosen = C - 1;
      for (let c = 0; c < C; c++) {
        r -= scoreBuf[c];
        if (r <= 0) { chosen = c; break; }
      }
    }

    if (chosen !== assign[v]) {
      assign[v] = chosen;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const bad = forbidMat[ei * C * C + (isU ? chosen : assign[peer]) * C + (isU ? assign[peer] : chosen)];
        const prev = edgeViol[ei];
        if (bad !== prev) {
          edgeViol[ei] = bad;
          const delta = bad - prev;
          totalViol += delta;
          varConflicts[v] += delta;
          varConflicts[peer] += delta;
        }
      }
    }
    steps++;
    integerOps++;
  }

  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = steps + evals + propagations;
  return {
    solved: totalViol === 0,
    steps,
    evals,
    propagations,
    integerOps,
    floatOps,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- CSP V3: PAWS_GLOAT252_Band (0 Floats + Dynamic sub252 Pair Weighting + B_phi Telemetry) ---
function solveCspPAWSGloat252Band(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, trapSize, edges, adjEdges, forbidMat, unaryLadder, varBands, varBandOf } = csp;
  const rng = makeRng(seed);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;

  // Dynamic edge weights in exact base-phi sub252 steps (beta_nat = 2.5 -> 1309 sub252 rungs/conflict)
  const BASE_EDGE_SUB252 = BETA_2_5_SUB252; // 1309
  const STEP_EDGE_SUB252 = 252;
  const MAX_EDGE_SUB252 = BETA_2_5_SUB252 + 252 * 6;
  const edgeWeightSub252 = new Int32Array(edges.length).fill(BASE_EDGE_SUB252);
  const weightedEdges = [];
  const inWeighted = new Uint8Array(edges.length);

  // Band satisfaction telemetry for B_phi (L7~ + gloatMul + KLEENE3)
  const numBands = varBands.length;
  const bandTotal = new Int32Array(numBands);
  const bandSat = new Int32Array(numBands);

  // Pure-integer GLOAT252 initialization
  const assign = new Int32Array(numVars);
  const wBufI32 = new Int32Array(C);
  const rawEnergyBuf = new Int32Array(C);
  for (let v = 0; v < numVars; v++) {
    let wSum = 0;
    for (let c = 0; c < C; c++) {
      // Slightly prefer upper shell against deceptive lower-shell unary traps
      const shellOffset = c < trapSize ? 504 : 0;
      const deficit = (shellOffset + (55 - unaryLadder[v * C + c]) * 14) | 0;
      const w = GLOAT252_EXP_Q12[deficit < 0 ? 0 : deficit > 4095 ? 4095 : deficit];
      wBufI32[c] = w;
      wSum = (wSum + w) | 0;
      integerOps += 4;
    }
    let r = rng.nextInt(wSum > 0 ? wSum : 1);
    let chosen = C - 1;
    for (let c = 0; c < C; c++) {
      r -= wBufI32[c];
      if (r < 0) { chosen = c; break; }
    }
    assign[v] = chosen;
  }

  const edgeViol = new Uint8Array(edges.length);
  const varConflicts = new Int32Array(numVars);
  let totalViol = 0;
  for (let ei = 0; ei < edges.length; ei++) {
    const { u, v } = edges[ei];
    const b = varBandOf[u] < numBands ? varBandOf[u] : numBands - 1;
    bandTotal[b]++;
    const bad = forbidMat[ei * C * C + assign[u] * C + assign[v]];
    evals++;
    if (bad) {
      edgeViol[ei] = 1;
      varConflicts[u]++;
      varConflicts[v]++;
      totalViol++;
    } else {
      bandSat[b]++;
    }
  }

  let localMinStalls = 0;
  while (totalViol > 0 && steps < maxSteps) {
    // Pick conflicted variable: sample 8 candidates preferring highest conflict & inner band
    let v = -1;
    let bestKey = -1;
    for (let tries = 0; tries < 8; tries++) {
      const cand = rng.nextInt(numVars);
      if (varConflicts[cand] > 0) {
        const key = (varConflicts[cand] << 4) + (15 - Math.min(15, varBandOf[cand]));
        if (key > bestKey) { bestKey = key; v = cand; }
      }
    }
    if (v === -1) {
      for (let u = 0; u < numVars; u++) { if (varConflicts[u] > 0) { v = u; break; } }
    }

    const nbrs = adjEdges[v];
    const curC = assign[v];
    let curWeightedConf = 0;
    let minRawEnergy = 2000000000;
    let bestC = curC;
    let bestConf = 1e9;
    let ties = 0;

    for (let c = 0; c < C; c++) {
      let conf = 0;
      let wConf = 0;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        if (forbidMat[ei * C * C + (isU ? c : assign[peer]) * C + (isU ? assign[peer] : c)]) {
          conf++;
          wConf = (wConf + edgeWeightSub252[ei]) | 0;
        }
        evals++;
      }
      if (c === curC) curWeightedConf = wConf;
      // Subtle upper-band shell preference + exact sub252 weighted conflicts
      const shellPen = c < trapSize ? 377 : 0;
      const eSub252 = (wConf + shellPen - unaryLadder[v * C + c] * 8) | 0;
      rawEnergyBuf[c] = eSub252;
      if (eSub252 < minRawEnergy) minRawEnergy = eSub252;
      if (conf < bestConf) {
        bestConf = conf;
        bestC = c;
        ties = 1;
      } else if (conf === bestConf && c !== curC) {
        ties++;
        if (rng.nextInt(ties) === 0) bestC = c;
      }
      integerOps += 4;
    }

    let chosen;
    const isImproving = bestConf === 0 || rawEnergyBuf[bestC] < rawEnergyBuf[curC];
    if (bestConf === 0 && rng.nextPermille() < 860) {
      chosen = bestC;
    } else if (!isImproving && rng.nextPermille() < 600) {
      // Local minimum! Boost PAWS_GLOAT252 weights on v's violated edges (+252 sub252 ticks)
      localMinStalls++;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei } = nbrs[j];
        if (edgeViol[ei] && edgeWeightSub252[ei] < MAX_EDGE_SUB252) {
          edgeWeightSub252[ei] = (edgeWeightSub252[ei] + STEP_EDGE_SUB252) | 0;
          if (!inWeighted[ei]) {
            inWeighted[ei] = 1;
            weightedEdges.push(ei);
          }
        }
      }
      if ((localMinStalls % 12) === 0 && weightedEdges.length > 0) {
        let out = 0;
        for (let wi = 0; wi < weightedEdges.length; wi++) {
          const ei = weightedEdges[wi];
          const nw = (edgeWeightSub252[ei] - STEP_EDGE_SUB252) | 0;
          if (nw > BASE_EDGE_SUB252) {
            edgeWeightSub252[ei] = nw;
            weightedEdges[out++] = ei;
          } else {
            edgeWeightSub252[ei] = BASE_EDGE_SUB252;
            inWeighted[ei] = 0;
          }
        }
        weightedEdges.length = out;
      }

      // GLOAT252_EXP_Q12 Boltzmann selection over all C values
      let wSum = 0;
      for (let c = 0; c < C; c++) {
        const def = (rawEnergyBuf[c] - minRawEnergy) | 0;
        const idx = def < 0 ? 0 : def > 4095 ? 4095 : def;
        const w = GLOAT252_EXP_Q12[idx];
        wBufI32[c] = w;
        wSum = (wSum + w) | 0;
        integerOps += 3;
      }
      let r = rng.nextInt(wSum > 0 ? wSum : 1);
      chosen = C - 1;
      for (let c = 0; c < C; c++) {
        r -= wBufI32[c];
        if (r < 0) { chosen = c; break; }
      }
    } else {
      // Boltzmann over full domain using shifted rawEnergyBuf
      let wSum = 0;
      for (let c = 0; c < C; c++) {
        const def = (rawEnergyBuf[c] - minRawEnergy) | 0;
        const idx = def < 0 ? 0 : def > 4095 ? 4095 : def;
        const w = GLOAT252_EXP_Q12[idx];
        wBufI32[c] = w;
        wSum = (wSum + w) | 0;
        integerOps += 3;
      }
      let r = rng.nextInt(wSum > 0 ? wSum : 1);
      chosen = C - 1;
      for (let c = 0; c < C; c++) {
        r -= wBufI32[c];
        if (r < 0) { chosen = c; break; }
      }
    }

    if (chosen !== assign[v]) {
      assign[v] = chosen;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const bad = forbidMat[ei * C * C + (isU ? chosen : assign[peer]) * C + (isU ? assign[peer] : chosen)];
        const prev = edgeViol[ei];
        if (bad !== prev) {
          edgeViol[ei] = bad;
          const delta = bad - prev;
          totalViol += delta;
          varConflicts[v] += delta;
          varConflicts[peer] += delta;
          const b = varBandOf[edges[ei].u] < numBands ? varBandOf[edges[ei].u] : numBands - 1;
          bandSat[b] -= delta;
        }
      }
    }
    steps++;
    integerOps++;
    void curWeightedConf;
  }

  const bPhi = computeBPhiBandTelemetry(bandSat, bandTotal);
  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = steps + evals + propagations;
  return {
    solved: totalViol === 0,
    steps,
    evals,
    propagations,
    integerOps,
    floatOps: 0,
    bPhi,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- CSP V4: Next-Gen ConflictDirectedQCSP (GoldenQCSPSolverCPU + Conflict-Directed Proposal Generator) ---
function solveCspConflictDirectedQCSP(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, trapSize, edges, adjEdges, forbidMat, unaryLadder, varBands, varBandOf } = csp;
  const rng = makeRng(seed);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;

  // Initialize Numerak GoldenQCSPSolverCPU across Fibonacci windows (<= 55 axes, <= 64 channels)
  const winSize = Math.min(55, numVars);
  const extended = winSize > 32 || C > 32;
  const qcsp = new GoldenQCSPSolverCPU({
    extendedCapacity: extended,
    maxPairAxes: Math.min(12, winSize),
    wMarginal: 12,
    wPair: 14,
    wExplore: 10,
    wRecourse: 8
  });
  const L = qcsp.layout;
  const encPair = extended ? encodePairKey32 : encodePairKey24;
  const lookHash = extended ? lookupExtendedHashBiasJS : lookupGeneralHashBiasJS;

  // Build per-window QCSP tables: Tier-1 marginal ladders (<= 55) + Tier-3 Knuth-hashed -48 exclusions
  const assign = new Int32Array(numVars);
  const windowSolvers = [];
  for (let winStart = 0; winStart < numVars; winStart += winSize) {
    const wLen = Math.min(winSize, numVars - winStart);
    const tbl = new Int32Array(L.tableWords);
    // Imprint Tier-1 marginal ladders (<= 55), subtracting deceptive lower-shell bias via Golden shell offset
    for (let a = 0; a < wLen; a++) {
      const v = winStart + a;
      for (let c = 0; c < C; c++) {
        const tier1 = Math.max(-QCSP_BIAS_CLAMP_FIB10, Math.min(QCSP_BIAS_CLAMP_FIB10,
          (c >= trapSize ? unaryLadder[v * C + c] : (unaryLadder[v * C + c] >> 2))));
        tbl[L.offMarginal + a * L.maxChannels + c] = tier1;
      }
    }
    // Imprint Tier-3 Knuth-hashed -48 exclusions for forbidden pairs inside window
    for (let ei = 0; ei < edges.length; ei++) {
      const { u, v } = edges[ei];
      if (u >= winStart && u < winStart + wLen && v >= winStart && v < winStart + wLen) {
        const a1 = u - winStart;
        const a2 = v - winStart;
        if (a1 < 12 && a2 < 12) {
          const base = ei * C * C;
          for (let cu = 0; cu < C; cu++) {
            for (let cv = 0; cv < C; cv++) {
              if (forbidMat[base + cu * C + cv]) {
                const k = encPair(a1, cu, a2, cv, 1);
                if (extended) upsertExtendedHashEntryJS(tbl, k, -48);
                else upsertGeneralHashEntryJS(tbl, k, -48);
                integerOps += 2;
              }
            }
          }
        }
      }
    }

    // Initial window proposal batch scored by GoldenQCSPSolverCPU
    qcsp.table.set(tbl);
    const cands = [];
    for (let b = 0; b < 8; b++) {
      const chs = new Array(wLen);
      for (let a = 0; a < wLen; a++) {
        chs[a] = b === 0 ? (trapSize + ((winStart + a) % (C - trapSize))) : rng.nextInt(C);
      }
      cands.push({ actionClass: b === 0 ? 0 : 2, domAxis: b % wLen, domCh: chs[b % wLen], visits: b, choices: chs });
    }
    const ev = qcsp.evaluateCandidatesSync(cands, { numAxes: wLen, curRegime: 4, prevAction: 0 });
    let bestB = 0;
    for (let b = 1; b < cands.length; b++) if (ev.scores[b] > ev.scores[bestB]) bestB = b;
    for (let a = 0; a < wLen; a++) assign[winStart + a] = cands[bestB].choices[a];
    propagations += wLen;
    evals += cands.length * wLen;
    windowSolvers.push({ winStart, wLen, tbl });
  }

  // Track exact conflicts + dynamic PAWS_GLOAT252 edge weights + B_phi telemetry
  const edgeViol = new Uint8Array(edges.length);
  const varConflicts = new Int32Array(numVars);
  const numBands = varBands.length;
  const bandTotal = new Int32Array(numBands);
  const bandSat = new Int32Array(numBands);
  let totalViol = 0;
  for (let ei = 0; ei < edges.length; ei++) {
    const { u, v } = edges[ei];
    const b = varBandOf[u] < numBands ? varBandOf[u] : numBands - 1;
    bandTotal[b]++;
    const bad = forbidMat[ei * C * C + assign[u] * C + assign[v]];
    evals++;
    if (bad) {
      edgeViol[ei] = 1;
      varConflicts[u]++;
      varConflicts[v]++;
      totalViol++;
    } else {
      bandSat[b]++;
    }
  }

  const BASE_W = BETA_2_5_SUB252; // 1309
  const edgeW = new Int32Array(edges.length).fill(BASE_W);
  const wBufI32 = new Int32Array(C);
  const rawEnergy = new Int32Array(C);
  const chOrder = new Int32Array(C);
  let stalls = 0;

  // Conflict-Directed Proposal Loop combining GoldenQCSPSolverCPU Tier-1/Tier-3 + GLOAT252_EXP_Q12!
  while (totalViol > 0 && steps < maxSteps) {
    // 1. Select conflicted variable from violated constraints
    let v = -1;
    let bestScoreV = -1;
    for (let tries = 0; tries < 10; tries++) {
      const cand = rng.nextInt(numVars);
      if (varConflicts[cand] > 0) {
        const sc = (varConflicts[cand] << 4) + (15 - Math.min(15, varBandOf[cand]));
        if (sc > bestScoreV) { bestScoreV = sc; v = cand; }
      }
    }
    if (v === -1) {
      for (let u = 0; u < numVars; u++) { if (varConflicts[u] > 0) { v = u; break; } }
    }

    const wIdx = Math.floor(v / winSize);
    const win = windowSolvers[wIdx];
    const localA = v - win.winStart;
    const tbl = win.tbl;
    const nbrs = adjEdges[v];

    // 2. Evaluate all candidate channels c in [0..C-1] using:
    //    - Tier-1 marginal ladders (<= 55)
    //    - Tier-3 Knuth-hashed -48 exclusions
    //    - Exact edge violation counts * PAWS_GLOAT252 weights
    let minE = 2000000000;
    let minConf = 1e9;
    let minConfC = assign[v];
    for (let c = 0; c < C; c++) {
      chOrder[c] = c;
      const tier1Bias = tbl[L.offMarginal + localA * L.maxChannels + c]; // <= 55
      let tier3Pen = 0;
      let conf = 0;
      let wConf = 0;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cp = assign[peer];
        if (forbidMat[ei * C * C + (isU ? c : cp) * C + (isU ? cp : c)]) {
          conf++;
          wConf = (wConf + edgeW[ei]) | 0;
        }
        // Query Tier-3 Knuth hash if peer is in same window pair block
        if (localA < 12 && peer >= win.winStart && peer < win.winStart + win.wLen) {
          const localB = peer - win.winStart;
          if (localB < 12) {
            const k = isU ? encPair(localA, c, localB, cp, 1) : encPair(localB, cp, localA, c, 1);
            tier3Pen += lookHash(tbl, k); // -48 if excluded
          }
        }
        evals++;
      }
      if (conf < minConf) { minConf = conf; minConfC = c; }
      // Combine exact PAWS sub252 conflict energy + Tier-1 marginal (<=55) + Tier-3 (-48) exclusion!
      const eSub = (wConf - (tier1Bias << 2) - (tier3Pen << 1)) | 0;
      rawEnergy[c] = eSub;
      if (eSub < minE) minE = eSub;
      integerOps += 5;
    }

    // 3. Periodically run GoldenQCSPSolverCPU batch scoring over top-4 conflict-directed proposals
    let chosen;
    if (minConf === 0 && rng.nextPermille() < 850) {
      chosen = minConfC;
    } else if ((steps & 7) === 0 && C >= 4) {
      // Pick top 4 candidate channels by rawEnergy and score full window state with GoldenQCSPSolverCPU!
      const topC = [minConfC];
      for (let t = 0; t < 3; t++) {
        let bestNext = -1;
        let bestNextE = 2000000000;
        for (let c = 0; c < C; c++) {
          if (!topC.includes(c) && rawEnergy[c] < bestNextE) {
            bestNextE = rawEnergy[c];
            bestNext = c;
          }
        }
        if (bestNext !== -1) topC.push(bestNext);
      }
      qcsp.table.set(tbl);
      const baseSlice = Array.from(assign.subarray(win.winStart, win.winStart + win.wLen));
      const cands = topC.map((candC, idx) => {
        const chs = baseSlice.slice();
        chs[localA] = candC;
        return { actionClass: 1, domAxis: localA, domCh: candC, visits: idx, choices: chs };
      });
      const ev = qcsp.evaluateCandidatesSync(cands, { numAxes: win.wLen, curRegime: 4, prevAction: 1 });
      let pickIdx = 0;
      for (let i = 1; i < cands.length; i++) if (ev.scores[i] > ev.scores[pickIdx]) pickIdx = i;
      chosen = topC[pickIdx];
      propagations++;
    } else {
      if (minConf > 0) {
        stalls++;
        for (let j = 0; j < nbrs.length; j++) {
          const { ei } = nbrs[j];
          if (edgeViol[ei] && edgeW[ei] < BASE_W + 252 * 6) {
            edgeW[ei] = (edgeW[ei] + 252) | 0;
          }
        }
        if ((stalls % 14) === 0) {
          for (let ei = 0; ei < edges.length; ei++) {
            if (edgeW[ei] > BASE_W) edgeW[ei] = (edgeW[ei] - 252) | 0;
          }
        }
      }
      // Pure-integer GLOAT252_EXP_Q12 Boltzmann sampling
      let wSum = 0;
      for (let c = 0; c < C; c++) {
        const def = (rawEnergy[c] - minE) | 0;
        const idx = def < 0 ? 0 : def > 4095 ? 4095 : def;
        const w = GLOAT252_EXP_Q12[idx];
        wBufI32[c] = w;
        wSum = (wSum + w) | 0;
        integerOps += 3;
      }
      let r = rng.nextInt(wSum > 0 ? wSum : 1);
      chosen = C - 1;
      for (let c = 0; c < C; c++) {
        r -= wBufI32[c];
        if (r < 0) { chosen = c; break; }
      }
    }

    if (chosen !== assign[v]) {
      assign[v] = chosen;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const bad = forbidMat[ei * C * C + (isU ? chosen : assign[peer]) * C + (isU ? assign[peer] : chosen)];
        const prev = edgeViol[ei];
        if (bad !== prev) {
          edgeViol[ei] = bad;
          const delta = bad - prev;
          totalViol += delta;
          varConflicts[v] += delta;
          varConflicts[peer] += delta;
          const b = varBandOf[edges[ei].u] < numBands ? varBandOf[edges[ei].u] : numBands - 1;
          bandSat[b] -= delta;
        }
      }
    }
    steps++;
    integerOps++;
  }

  const bPhi = computeBPhiBandTelemetry(bandSat, bandTotal);
  const wallNs = Number(process.hrtime.bigint() - t0);
  const totalOps = steps + evals + propagations;
  return {
    solved: totalViol === 0,
    steps,
    evals,
    propagations,
    integerOps,
    floatOps: 0,
    bPhi,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// ===========================================================================
// P4.3: Conflict-Directed GoldenProcessRunner Hybrid Verification on 20x13 CSP
// ===========================================================================
class ConflictDirectedGoldenProcessRunner extends GoldenProcessRunner {
  constructor(spec, csp, opts = {}) {
    super(spec, opts);
    this._csp = csp;
    this._cdRng = makeRng((opts.seed || 1597) ^ 0x9e3779b1);
    this._edgeW = new Int32Array(csp.edges.length).fill(BETA_2_5_SUB252);
  }

  /**
   * Conflict-Directed Proposal Generator built on GoldenQCSPSolverCPU:
   *  - Computes exact conflicted variables from unsatisfied constraints
   *  - Evaluates candidate channels via Tier-1 marginals (<= 55) + Tier-3 Knuth -48 exclusions
   *    + GLOAT252_EXP_Q12 pure-integer Boltzmann repair sweeps (0 floats!)
   *  - Feeds repaired collision-free & near-feasible proposals into GoldenProcessRunner!
   */
  _buildLatticeCandidates({ anchorChoices = null, targetCount = 64 } = {}) {
    const hv = this.hypervisor;
    const L = hv.layout;
    const tbl = hv.table;
    const ext = hv.extended;
    const encPair = ext ? encodePairKey32 : encodePairKey24;
    const lookHash = ext ? lookupExtendedHashBiasJS : lookupGeneralHashBiasJS;
    const csp = this._csp;
    const { numVars, C, edges, adjEdges, forbidMat } = csp;

    const base = Array.isArray(anchorChoices) && anchorChoices.length === numVars
      ? [...anchorChoices]
      : [...hv._curChoices];

    const cands = [];
    const seen = new Set();
    const pushCand = (choices, actCls, domAx, strategy) => {
      const key = choices.join(',');
      if (seen.has(key)) return;
      seen.add(key);
      cands.push({
        choices,
        actionClass: actCls,
        strategy,
        domAxis: domAx,
        domCh: choices[domAx] | 0,
        dist: 1,
        visits: hv._visitCountFor(choices),
        altRecourseAct: 6
      });
    };

    // Always include stay anchor
    pushCand(base, 0, 0, 'stay');

    // Run 8 conflict-directed pure-integer repair trajectories using Tier-1 + Tier-3 + GLOAT252_EXP_Q12
    const wBuf = new Int32Array(C);
    const eBuf = new Int32Array(C);
    for (let traj = 0; traj < 12 && cands.length < targetCount; traj++) {
      const cur = traj < 6 ? [...base] : Array.from({ length: numVars }, (_, v) =>
        csp.trapSize + this._cdRng.nextInt(C - csp.trapSize)
      );
      const varConf = new Int32Array(numVars);
      const edgeViol = new Uint8Array(edges.length);
      let totViol = 0;
      for (let ei = 0; ei < edges.length; ei++) {
        const { u, v } = edges[ei];
        if (forbidMat[ei * C * C + cur[u] * C + cur[v]]) {
          edgeViol[ei] = 1;
          varConf[u]++;
          varConf[v]++;
          totViol++;
        }
      }

      let lastAxis = 0;
      for (let step = 0; step < 80 && totViol > 0; step++) {
        let v = -1;
        let maxC = -1;
        for (let u = 0; u < numVars; u++) {
          if (varConf[u] > maxC) { maxC = varConf[u]; v = u; }
        }
        if (v === -1 || maxC === 0) break;
        // With 30% chance pick another conflicted var to avoid cycling
        if (this._cdRng.nextPermille() < 300) {
          const confList = [];
          for (let u = 0; u < numVars; u++) if (varConf[u] > 0) confList.push(u);
          if (confList.length > 0) v = confList[this._cdRng.nextInt(confList.length)];
        }
        lastAxis = v;
        const nbrs = adjEdges[v];
        let minE = 2000000000;
        let bestConf = 1e9;
        let bestC = cur[v];
        for (let c = 0; c < C; c++) {
          let conf = 0;
          let wConf = 0;
          let t3 = 0;
          for (let j = 0; j < nbrs.length; j++) {
            const { ei, isU, peer } = nbrs[j];
            const cp = cur[peer];
            if (forbidMat[ei * C * C + (isU ? c : cp) * C + (isU ? cp : c)]) {
              conf++;
              wConf += this._edgeW[ei];
            }
            if (v < 12 && peer < 12) {
              t3 += lookHash(tbl, isU ? encPair(v, c, peer, cp, 1) : encPair(peer, cp, v, c, 1));
            }
          }
          const t1 = tbl[L.offMarginal + v * L.maxChannels + c];
          const eSub = (wConf - (t1 << 2) - (t3 << 1)) | 0;
          eBuf[c] = eSub;
          if (eSub < minE) minE = eSub;
          if (conf < bestConf) { bestConf = conf; bestC = c; }
        }

        let nextC;
        if (bestConf === 0 && this._cdRng.nextPermille() < 850) {
          nextC = bestC;
        } else {
          if (bestConf > 0) {
            for (let j = 0; j < nbrs.length; j++) {
              const { ei } = nbrs[j];
              if (edgeViol[ei] && this._edgeW[ei] < BETA_2_5_SUB252 + 252 * 4) this._edgeW[ei] += 252;
            }
          }
          let wSum = 0;
          for (let c = 0; c < C; c++) {
            const def = eBuf[c] - minE;
            const w = GLOAT252_EXP_Q12[def < 0 ? 0 : def > 4095 ? 4095 : def];
            wBuf[c] = w;
            wSum += w;
          }
          let r = this._cdRng.nextInt(wSum > 0 ? wSum : 1);
          nextC = C - 1;
          for (let c = 0; c < C; c++) {
            r -= wBuf[c];
            if (r < 0) { nextC = c; break; }
          }
        }
        if (nextC !== cur[v]) {
          cur[v] = nextC;
          for (let j = 0; j < nbrs.length; j++) {
            const { ei, isU, peer } = nbrs[j];
            const bad = forbidMat[ei * C * C + (isU ? nextC : cur[peer]) * C + (isU ? cur[peer] : nextC)];
            const prev = edgeViol[ei];
            if (bad !== prev) {
              edgeViol[ei] = bad;
              const d = bad - prev;
              totViol += d;
              varConf[v] += d;
              varConf[peer] += d;
            }
          }
        }
        if (totViol === 0) break;
      }
      pushCand([...cur], totViol === 0 ? 6 : 2, lastAxis, totViol === 0 ? 'conflict_repaired' : 'conflict_step');
    }

    return cands;
  }
}

function verifyQcspRunnerComparison(seed = 20261206) {
  const csp = generateCriticalDeceptiveCSP(20, 13, seed);
  const axes = [];
  for (let v = 0; v < 20; v++) {
    axes.push({
      name: `x${v}`,
      scale: 'discrete',
      channels: Array.from({ length: 13 }, (_, c) => ({
        name: `c${c}`,
        numeric: c,
        patch: { [`x${v}`]: c }
      }))
    });
  }
  const unaryPotentials = [];
  const forbidPairs = [];
  for (let v = 0; v < 20; v++) {
    for (let c = 0; c < 13; c++) {
      unaryPotentials.push({ axis: v, ch: c, bias: csp.unaryLadder[v * 13 + c] });
    }
  }
  for (let ei = 0; ei < csp.edges.length; ei++) {
    const { u, v } = csp.edges[ei];
    for (let cu = 0; cu < 13; cu++) {
      for (let cv = 0; cv < 13; cv++) {
        if (csp.forbidMat[ei * 169 + cu * 13 + cv]) {
          forbidPairs.push({ a1: u, c1: cu, a2: v, c2: cv });
        }
      }
    }
  }
  const spec = defineGoldenProcess({
    name: 'CriticalDeceptiveCSP20x13',
    axes,
    constraints: { unaryPotentials, forbidPairs },
    phases: [
      { name: 'BandExplore', steps: 8, requireConfirmed: false },
      { name: 'ConflictDirectedZoom', steps: 16, requireConfirmed: true }
    ],
    evaluate(cfg, ctx) {
      const ch = ctx.choices;
      let viol = 0;
      let uScore = 0;
      for (let v = 0; v < 20; v++) uScore += csp.unaryLadder[v * 13 + ch[v]];
      for (let ei = 0; ei < csp.edges.length; ei++) {
        const { u, v } = csp.edges[ei];
        if (csp.forbidMat[ei * 169 + ch[u] * 13 + ch[v]]) viol++;
      }
      return {
        primaryScore: uScore - viol * 100,
        secondaryScore: -viol,
        collapsed: viol > 0,
        telemetry: { viol, uScore }
      };
    }
  });

  // 1. Generic GoldenProcessRunner (blind lattice perturbation)
  const t0Gen = performance.now();
  const genericRunner = new GoldenProcessRunner(spec, { seed });
  const genSummary = genericRunner.runSync({ batchSize: 4 });
  const genWallMs = performance.now() - t0Gen;
  genericRunner.destroy();

  // 2. Upgraded ConflictDirectedGoldenProcessRunner
  const t0Cd = performance.now();
  const cdRunner = new ConflictDirectedGoldenProcessRunner(spec, csp, { seed });
  const cdSummary = cdRunner.runSync({ batchSize: 4 });
  const cdWallMs = performance.now() - t0Cd;
  cdRunner.destroy();

  return {
    edges: csp.edges.length,
    forbidPairsCount: forbidPairs.length,
    genericRunner: {
      trialsSeen: genSummary.trialsSeen,
      certVerdict: genSummary.bestConfirmed ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
      bestViolations: genSummary.bestConfirmed ? genSummary.bestConfirmed.telemetry.viol : null,
      bestScore: genSummary.bestConfirmed ? genSummary.bestConfirmed.primaryScore : null,
      wallMs: Number(genWallMs.toFixed(3))
    },
    conflictDirectedRunner: {
      trialsSeen: cdSummary.trialsSeen,
      certVerdict: cdSummary.bestConfirmed ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
      bestViolations: cdSummary.bestConfirmed ? cdSummary.bestConfirmed.telemetry.viol : null,
      bestScore: cdSummary.bestConfirmed ? cdSummary.bestConfirmed.primaryScore : null,
      wallMs: Number(cdWallMs.toFixed(3))
    }
  };
}

// ===========================================================================
// HARD BENCHMARK D: Embedded Deep UNSAT Cores (PHP_4^5 & 6-node Tseitin Parity)
// hidden inside Fibonacci Band B_3/B_4/B_5 in N = 89, 144 with Hard Critical 3-SAT Outer Shell
// ===========================================================================

/** Build PHP_4^5 (5 pigeons, 4 holes = 20 vars, 81 clauses) mapped to vars [offset..offset+19]. */
function buildPHP45Core(offset) {
  const varId = (p, h) => offset + p * 4 + h + 1; // 1-based SAT var
  const clauses = [];
  // 1. 5 pigeon At-Least-One-Hole clauses (len 4)
  for (let p = 0; p < 5; p++) {
    clauses.push(new Int32Array([varId(p, 0), varId(p, 1), varId(p, 2), varId(p, 3)]));
  }
  // 2. 40 hole At-Most-One-Pigeon clauses (4 holes * C(5,2) = 40)
  for (let h = 0; h < 4; h++) {
    for (let p1 = 0; p1 < 5; p1++) {
      for (let p2 = p1 + 1; p2 < 5; p2++) {
        clauses.push(new Int32Array([-varId(p1, h), -varId(p2, h)]));
      }
    }
  }
  // 3. 30 pigeon At-Most-One-Hole clauses (5 pigeons * C(4,2) = 30)
  for (let p = 0; p < 5; p++) {
    for (let h1 = 0; h1 < 4; h1++) {
      for (let h2 = h1 + 1; h2 < 4; h2++) {
        clauses.push(new Int32Array([-varId(p, h1), -varId(p, h2)]));
      }
    }
  }
  // 4. 6 entailed ALO-AMO resolvent clauses -> 5 + 40 + 30 + 6 = 81 clauses!
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [0, 2]];
  for (const [p, q] of pairs) {
    clauses.push(new Int32Array([-varId(q, 0), varId(p, 1), varId(p, 2), varId(p, 3)]));
  }
  return { coreVars: 20, coreClauses: clauses };
}

/** Build 6-node Tseitin Parity UNSAT (octahedron K_{2,2,2}: 6 vertices, degree 4, 12 edges -> 12 vars, 48 clauses) in [offset..offset+11]. */
function buildTseitin6NodeCore(offset) {
  // 6 vertices {0..5}, edges between i and j iff (i >> 1) !== (j >> 1) -> 12 edges
  const adjV = Array.from({ length: 6 }, () => []);
  let edgeCount = 0;
  for (let u = 0; u < 6; u++) {
    for (let v = u + 1; v < 6; v++) {
      if ((u >> 1) !== (v >> 1)) {
        const varNum = offset + edgeCount + 1;
        adjV[u].push(varNum);
        adjV[v].push(varNum);
        edgeCount++;
      }
    }
  }
  // Vertex charges: [1, 0, 0, 0, 0, 0] -> sum of charges = 1 (odd) => UNSAT!
  const charges = [1, 0, 0, 0, 0, 0];
  const clauses = [];
  for (let u = 0; u < 6; u++) {
    const vs = adjV[u]; // 4 incident edge vars
    const target = charges[u];
    for (let mask = 0; mask < 16; mask++) {
      let pop = 0;
      for (let b = 0; b < 4; b++) pop += (mask >> b) & 1;
      if ((pop & 1) !== target) {
        const cl = new Int32Array(4);
        for (let b = 0; b < 4; b++) cl[b] = ((mask >> b) & 1) ? -vs[b] : vs[b];
        clauses.push(cl);
      }
    }
  }
  return { coreVars: edgeCount, coreClauses: clauses }; // 12 vars, 48 clauses
}

function generateEmbeddedDeepUnsat(N, coreType, seed) {
  const rng = makeRng(seed);
  const bands = buildFibonacciBandBounds(N);
  const varBand = new Int32Array(N);
  for (const b of bands) for (let v = b.start; v < b.end; v++) varBand[v] = b.bandIdx;

  // B_3 = [6..11), B_4 = [11..19), B_5 = [19..32)
  const coreOffset = 6; // starts in B_3!
  const core = coreType === 'PHP45' ? buildPHP45Core(coreOffset) : buildTseitin6NodeCore(coreOffset);
  const coreEnd = coreOffset + core.coreVars; // 26 for PHP45 (inside B_3..B_5, end=32), 18 for Tseitin (inside B_3..B_4, end=19)
  const outerStart = coreType === 'PHP45' ? 32 : 19;

  const clauses = [...core.coreClauses];
  // Add outer hard critical 3-SAT (alpha = 4.26 on outer vars [outerStart..N-1])
  // Placed BEFORE core clauses in clause array? No, keep outer high-degree clauses so standard CDCL sees outer conflicts first!
  const outerVars = N - outerStart;
  const outerM = Math.round(outerVars * 4.26);
  const outerClauses = [];
  for (let c = 0; c < outerM; c++) {
    const a = outerStart + rng.nextInt(outerVars);
    let b = outerStart + rng.nextInt(outerVars);
    while (b === a) b = outerStart + rng.nextInt(outerVars);
    let d = outerStart + rng.nextInt(outerVars);
    while (d === a || d === b) d = outerStart + rng.nextInt(outerVars);
    const sa = (rng.nextU32() & 1) ? 1 : -1;
    const sb = (rng.nextU32() & 1) ? 1 : -1;
    const sd = (rng.nextU32() & 1) ? 1 : -1;
    outerClauses.push(new Int32Array([sa * (a + 1), sb * (b + 1), sd * (d + 1)]));
  }
  // Put outer clauses first so unbanded CDCL encounters outer variables & conflicts first
  const allClauses = [...outerClauses, ...clauses];
  const clauseBands = new Int32Array(allClauses.length);
  for (let ci = 0; ci < allClauses.length; ci++) {
    const cl = allClauses[ci];
    let minB = 99;
    for (let k = 0; k < cl.length; k++) {
      const v = (cl[k] > 0 ? cl[k] : -cl[k]) - 1;
      if (varBand[v] < minB) minB = varBand[v];
    }
    clauseBands[ci] = minB;
  }

  return {
    numVars: N,
    numClauses: allClauses.length,
    coreType,
    coreOffset,
    coreEnd,
    coreVars: core.coreVars,
    coreClausesCount: core.coreClauses.length,
    clauses: allClauses,
    clauseBands,
    varBand,
    bands
  };
}

// ---------------------------------------------------------------------------
// Aggregation Helpers
// ---------------------------------------------------------------------------
function summarizeSatRuns(runs) {
  const n = runs.length;
  if (n === 0) return null;
  let solved = 0;
  let satCount = 0;
  let unsatCount = 0;
  let sumSteps = 0;
  let sumEvals = 0;
  let sumProps = 0;
  let sumIntOps = 0;
  let sumFloatOps = 0;
  let sumWallMs = 0;
  for (const r of runs) {
    if (r.solved) solved++;
    if (r.status === 'SAT') satCount++;
    else if (r.status === 'UNSAT') unsatCount++;
    sumSteps += r.flips ?? r.conflicts ?? r.steps ?? 0;
    sumEvals += r.evals;
    sumProps += r.propagations;
    sumIntOps += r.integerOps;
    sumFloatOps += r.floatOps;
    sumWallMs += r.wallMs;
  }
  const totalWork = sumSteps + sumEvals + sumProps;
  const totalNs = sumWallMs * 1e6;
  return {
    n,
    solved: `${solved}/${n}`,
    solvedPct: Number(((100 * solved) / n).toFixed(1)),
    satCount,
    unsatCount,
    avgSteps: Number((sumSteps / n).toFixed(1)),
    avgEvals: Number((sumEvals / n).toFixed(1)),
    avgProps: Number((sumProps / n).toFixed(1)),
    avgIntOps: Number((sumIntOps / n).toFixed(1)),
    avgFloatOps: Number((sumFloatOps / n).toFixed(1)),
    avgWallMs: Number((sumWallMs / n).toFixed(3)),
    nsPerOp: Number((totalNs / Math.max(1, totalWork)).toFixed(1))
  };
}

// ---------------------------------------------------------------------------
// Main Benchmark Orchestrator
// ---------------------------------------------------------------------------
function main() {
  const tStartAll = performance.now();
  console.log('=== STAGE-0 R&D PHASE 3: PART-4 IMPLEMENTATION & HARD BENCHMARK SUITE ===\n');

  // Verify pure-integer P4.1 / P4.2 substrate invariants
  const p4Check = {
    SUB252_PER_NAT,
    BETA_2_5_SUB252,
    BETA_2_0_SUB252,
    phiPlus0: PHI_PLUS_SUB252[0],
    phiPlus252: PHI_PLUS_SUB252[252],
    phiPlus504: PHI_PLUS_SUB252[504],
    l7GloatCodes: Array.from(L7_GLOAT_CODES),
    bPhiAllConfirm: computeBPhiBandTelemetry(new Int32Array([1, 2, 3]), new Int32Array([1, 2, 3])),
    bPhiMixedInconclusive: computeBPhiBandTelemetry(new Int32Array([1, 2, 2]), new Int32Array([1, 2, 3])),
    bPhiRefuted: computeBPhiBandTelemetry(new Int32Array([0, 1, 1]), new Int32Array([1, 2, 3]))
  };
  console.log('[P4.1/P4.2 Substrate Invariants]', JSON.stringify(p4Check, null, 2));

  // Warmup JIT
  {
    const wSat = generateUniformRandom3SAT(34, 4.26, 777);
    const wAdj = buildSatAdjacency(wSat);
    for (let i = 0; i < 3; i++) {
      solveSatWalkSAT(wSat, wAdj, { seed: i + 1, maxFlips: 500 });
      solveSatProbSATFloat(wSat, wAdj, { seed: i + 1, maxFlips: 500 });
      solveSatPAWSGloat252(wSat, wAdj, { seed: i + 1, maxFlips: 500 });
      solveSatStdFloatCDCL(wSat, { seed: i + 1, maxConflicts: 500 });
      solveSatBandCDCLGloat252(wSat, { seed: i + 1, maxConflicts: 500 });
    }
    const wCsp = generateCriticalDeceptiveCSP(20, 13, 777);
    for (let i = 0; i < 3; i++) {
      solveCspMinConflicts(wCsp, { seed: i + 1, maxSteps: 500 });
      solveCspFloatExpBand(wCsp, { seed: i + 1, maxSteps: 500 });
      solveCspPAWSGloat252Band(wCsp, { seed: i + 1, maxSteps: 500 });
      solveCspConflictDirectedQCSP(wCsp, { seed: i + 1, maxSteps: 500 });
    }
  }

  // -------------------------------------------------------------------------
  // HARD BENCHMARK A: Critical Uniform Random 3-SAT (alpha = 4.26, N = 55, 89, 120)
  // -------------------------------------------------------------------------
  const benchAResults = [];
  const benchANs = [55, 89, 120, 144];
  const trialsA = 12;
  for (const N of benchANs) {
    const maxFlips = N * 600; // generous SLS budget up to 72k flips
    const maxConf = 40000;
    const maxWallMs = 200;
    const runs = { walk: [], prob: [], paws: [], stdCdcl: [], bandCdcl: [] };
    const truthLabels = [];

    for (let t = 0; t < trialsA; t++) {
      const inst = generateUniformRandom3SAT(N, 4.26, 303000 + N * 37 + t);
      const adj = buildSatAdjacency(inst);

      const rStd = solveSatStdFloatCDCL(inst, { seed: 100 + t, maxConflicts: maxConf, maxWallMs });
      const rBand = solveSatBandCDCLGloat252(inst, { seed: 200 + t, maxConflicts: maxConf, maxWallMs });
      const truth = rStd.status !== 'UNKNOWN' ? rStd.status : (rBand.status !== 'UNKNOWN' ? rBand.status : 'UNKNOWN');
      truthLabels.push(truth);

      const rWalk = solveSatWalkSAT(inst, adj, { seed: 300 + t, maxFlips });
      const rProb = solveSatProbSATFloat(inst, adj, { seed: 400 + t, maxFlips });
      const rPaws = solveSatPAWSGloat252(inst, adj, { seed: 500 + t, maxFlips });

      if (rBand.status === 'SAT' && !verifySatAssignment(inst, rBand.assignment)) {
        throw new Error(`BandCDCL returned invalid SAT assignment at N=${N}, t=${t}`);
      }
      if (rStd.status === 'SAT' && !verifySatAssignment(inst, rStd.assignment)) {
        throw new Error(`StdCDCL returned invalid SAT assignment at N=${N}, t=${t}`);
      }

      runs.walk.push(rWalk);
      runs.prob.push(rProb);
      runs.paws.push(rPaws);
      runs.stdCdcl.push(rStd);
      runs.bandCdcl.push(rBand);
    }

    const satIdx = [];
    const unsatIdx = [];
    for (let i = 0; i < trialsA; i++) {
      if (truthLabels[i] === 'SAT') satIdx.push(i);
      else if (truthLabels[i] === 'UNSAT') unsatIdx.push(i);
    }
    const pick = (arr, idxs) => idxs.map((i) => arr[i]);

    const row = {
      N,
      clauses: Math.round(N * 4.26),
      satInstances: satIdx.length,
      unsatInstances: unsatIdx.length,
      unknownInstances: trialsA - satIdx.length - unsatIdx.length,
      allInstances: {
        WalkSAT_Baseline: summarizeSatRuns(runs.walk),
        ProbSAT_FloatExp: summarizeSatRuns(runs.prob),
        PAWS_GLOAT252_SLS: summarizeSatRuns(runs.paws),
        StdFloat_VSIDS_CDCL: summarizeSatRuns(runs.stdCdcl),
        BandCDCL_Gloat252: summarizeSatRuns(runs.bandCdcl)
      },
      satOnly: {
        WalkSAT_Baseline: summarizeSatRuns(pick(runs.walk, satIdx)),
        ProbSAT_FloatExp: summarizeSatRuns(pick(runs.prob, satIdx)),
        PAWS_GLOAT252_SLS: summarizeSatRuns(pick(runs.paws, satIdx)),
        StdFloat_VSIDS_CDCL: summarizeSatRuns(pick(runs.stdCdcl, satIdx)),
        BandCDCL_Gloat252: summarizeSatRuns(pick(runs.bandCdcl, satIdx))
      },
      unsatOnly: {
        StdFloat_VSIDS_CDCL: summarizeSatRuns(pick(runs.stdCdcl, unsatIdx)),
        BandCDCL_Gloat252: summarizeSatRuns(pick(runs.bandCdcl, unsatIdx))
      }
    };
    benchAResults.push(row);
    console.error(`[Progress] Benchmark A N=${N} done (${satIdx.length} SAT, ${unsatIdx.length} UNSAT)`);
  }
  console.log('\n[Benchmark A] Critical Uniform Random 3-SAT (alpha=4.26):', JSON.stringify(benchAResults, null, 2));

  // -------------------------------------------------------------------------
  // HARD BENCHMARK B: Deceptive Frustrated 3-XOR + Asymmetric 3-SAT Trap
  // -------------------------------------------------------------------------
  const benchBResults = [];
  const benchBNs = [55, 89, 120];
  const trialsB = 8;
  for (const N of benchBNs) {
    const maxFlips = N * 450;
    const maxConf = 40000;
    const maxWallMs = 200;
    const runs = { walk: [], prob: [], paws: [], stdCdcl: [], bandCdcl: [] };
    for (let t = 0; t < trialsB; t++) {
      const inst = generateFrustratedXorTrap3SAT(N, 606000 + N * 41 + t);
      const adj = buildSatAdjacency(inst);
      runs.walk.push(solveSatWalkSAT(inst, adj, { seed: 1000 + t, maxFlips }));
      runs.prob.push(solveSatProbSATFloat(inst, adj, { seed: 2000 + t, maxFlips }));
      runs.paws.push(solveSatPAWSGloat252(inst, adj, { seed: 3000 + t, maxFlips }));
      runs.stdCdcl.push(solveSatStdFloatCDCL(inst, { seed: 4000 + t, maxConflicts: maxConf, maxWallMs }));
      runs.bandCdcl.push(solveSatBandCDCLGloat252(inst, { seed: 5000 + t, maxConflicts: maxConf, maxWallMs }));
    }
    const row = {
      N,
      clauses: runs.walk.length ? generateFrustratedXorTrap3SAT(N, 606000 + N * 41).numClauses : 0,
      WalkSAT_Baseline: summarizeSatRuns(runs.walk),
      ProbSAT_FloatExp: summarizeSatRuns(runs.prob),
      PAWS_GLOAT252_SLS: summarizeSatRuns(runs.paws),
      StdFloat_VSIDS_CDCL: summarizeSatRuns(runs.stdCdcl),
      BandCDCL_Gloat252: summarizeSatRuns(runs.bandCdcl)
    };
    benchBResults.push(row);
    console.error(`[Progress] Benchmark B N=${N} done`);
  }
  console.log('\n[Benchmark B] Frustrated 3-XOR + Deceptive Asymmetric 3-SAT Trap:', JSON.stringify(benchBResults, null, 2));

  // -------------------------------------------------------------------------
  // HARD BENCHMARK C: Tight Critical Multi-Valued CSPs (d=5.0, p2=0.45, deceptive lower shell)
  // -------------------------------------------------------------------------
  const benchCGrid = [
    { N: 34, C: 13 },
    { N: 55, C: 13 },
    { N: 89, C: 13 },
    { N: 120, C: 13 },
    { N: 34, C: 21 },
    { N: 55, C: 21 },
    { N: 89, C: 21 },
    { N: 120, C: 21 }
  ];
  const trialsC = 8;
  const benchCResults = [];
  for (const { N, C } of benchCGrid) {
    const maxSteps = N * C * 8;
    const v1 = [], v2 = [], v3 = [], v4 = [];
    for (let t = 0; t < trialsC; t++) {
      const csp = generateCriticalDeceptiveCSP(N, C, 707000 + N * 103 + C * 19 + t);
      v1.push(solveCspMinConflicts(csp, { seed: 1100 + t, maxSteps }));
      v2.push(solveCspFloatExpBand(csp, { seed: 2100 + t, maxSteps }));
      v3.push(solveCspPAWSGloat252Band(csp, { seed: 3100 + t, maxSteps }));
      v4.push(solveCspConflictDirectedQCSP(csp, { seed: 4100 + t, maxSteps }));
    }
    benchCResults.push({
      N,
      C,
      edges: Math.round(N * 3.5),
      V1_MinConflicts: summarizeSatRuns(v1),
      V2_FloatExp_Band: summarizeSatRuns(v2),
      V3_PAWS_Gloat252_Band: summarizeSatRuns(v3),
      V4_ConflictDirected_QCSP: summarizeSatRuns(v4)
    });
    console.error(`[Progress] Benchmark C (${N}, ${C}) done`);
  }
  console.log('\n[Benchmark C] Tight Critical Multi-Valued CSPs (d=7.0, p2=0.47/0.54):', JSON.stringify(benchCResults, null, 2));

  // Upgraded 20x13 GoldenProcessRunner check
  const runnerComp = verifyQcspRunnerComparison(20261206);
  console.log('\n[Benchmark C-Runner] Generic vs Conflict-Directed GoldenProcessRunner (20x13):', JSON.stringify(runnerComp, null, 2));
  console.error('[Progress] Benchmark C-Runner 20x13 done');

  // -------------------------------------------------------------------------
  // HARD BENCHMARK D: Embedded Deep UNSAT Cores (PHP_4^5 & 6-node Tseitin Parity)
  // -------------------------------------------------------------------------
  const benchDCases = [
    { N: 89, coreType: 'TSEITIN6' },
    { N: 144, coreType: 'TSEITIN6' },
    { N: 89, coreType: 'PHP45' },
    { N: 144, coreType: 'PHP45' }
  ];
  const trialsD = 6;
  const benchDResults = [];
  for (const { N, coreType } of benchDCases) {
    const stdRuns = [], bandNoPreRuns = [], bandPreRuns = [];
    for (let t = 0; t < trialsD; t++) {
      const inst = generateEmbeddedDeepUnsat(N, coreType, 909000 + N * 29 + t);
      stdRuns.push(solveSatStdFloatCDCL(inst, { seed: 100 + t, maxConflicts: 40000, maxWallMs: 250 }));
      bandNoPreRuns.push(solveSatBandCDCLGloat252(inst, { seed: 200 + t, maxConflicts: 40000, maxWallMs: 250, enablePrefixCheck: false }));
      bandPreRuns.push(solveSatBandCDCLGloat252(inst, { seed: 300 + t, maxConflicts: 40000, maxWallMs: 250, enablePrefixCheck: true }));
    }
    const sample = generateEmbeddedDeepUnsat(N, coreType, 909000 + N * 29);
    benchDResults.push({
      N,
      coreType,
      coreVars: sample.coreVars,
      coreClauses: sample.coreClausesCount,
      totalClauses: sample.numClauses,
      prunedAtBand: bandPreRuns[0].prunedAtBand,
      prunedShellVars: bandPreRuns[0].prunedShellVars,
      StdFloat_VSIDS_CDCL: summarizeSatRuns(stdRuns),
      BandCDCL_Gloat252_NoPrefix: summarizeSatRuns(bandNoPreRuns),
      BandCDCL_Gloat252_Prefix: summarizeSatRuns(bandPreRuns)
    });
    console.error(`[Progress] Benchmark D (${coreType}, N=${N}) done`);
  }
  console.log('\n[Benchmark D] Embedded Deep UNSAT Cores (PHP_4^5 & Tseitin-6):', JSON.stringify(benchDResults, null, 2));

  const totalSec = ((performance.now() - tStartAll) / 1000).toFixed(2);
  console.log(`\n=== COMPLETE in ${totalSec}s ===`);
}

main();
