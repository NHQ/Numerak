#!/usr/bin/env node
/**
 * Golden Satisfiability (phi-SAT) Extension Study 2 Probe & Benchmark Suite
 *
 * Covers:
 *  1. Numerak Pure-Integer Substrate Audit (GoldenGloat GLOAT16_UNIFORM_252, Q16.16 Gaussian LUTs, GoldenQCSPSolverCPU)
 *  2. Pure Golden Boolean Logic (B_phi):
 *     - Kleene-phi Min-Max-Complement De Morgan Lattice + KLEENE3 threshold collapse homomorphisms
 *     - Pure-Gloat Multiplicative / Log-Sum Golden Logic (1-add gloatMul conjunction, dual co-norm,
 *       Goguen residuated implication, pure-i32 Zeckendorf '11'-implication)
 *     - Exhaustive algebraic verification across ALL pairs & triples
 *  3. Golden Quantum Bands (B_0={1}, B_1={2}, B_2={3}, B_3={5}, B_4={8}, B_5={13}, B_6={21})
 *     + 4-Variant Benchmarks measuring BOTH Operation Counts AND Wall-Clock Latency (ms, ns/op):
 *       V1: Standard Float/Linear Baseline (WalkSAT + DPLL / Flat Min-Conflicts)
 *       V2: Float-Exp Golden-Band Asymmetric Solver (Math.exp / Math.pow across Fibonacci shells)
 *       V3: Pure-Integer GoldenGloat (GLOAT16_UNIFORM_252) Quantum-Band Solver (1-add sub252 + i32 ladders)
 *       V4: Golden QCSP Multi-Band / Band-Zoom (Numerak GoldenQCSPSolverCPU + GoldenProcessRunner)
 */

import { performance } from 'node:perf_hooks';
import {
  PHI,
  LOG_PHI,
  CONSTANT_C
} from '../../codec/GoldenLogBridge.js';
import {
  GLOAT_GLOG_SUB,
  GLOAT16_REGULAR,
  GLOAT16_UNIFORM_252,
  encodeGloat,
  decodeGloat,
  gloatOne,
  gloatNeg,
  gloatRecip,
  gloatCmp,
  gloatMul,
  gloatDiv,
  gloatAdd,
  gloatSub,
  phiPlusQ16,
  phiMinusQ16,
  encodeUProb8,
  decodeUProb8,
  uprob8Mul
} from '../../codec/GoldenGloat.js';
import {
  QCSP_BIAS_CLAMP_FIB10,
  KNUTH_GOLDEN_HASH_32,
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
  GoldenProcessRunner
} from '../../deep_learning/GoldenProcessSpec.js';

// ---------------------------------------------------------------------------
// Deterministic Pure-Integer Mulberry32 PRNG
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

const FIBS = [0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377];
const FIB_LADDER = new Int32Array([1, 2, 3, 5, 8, 13, 21, 34, 55]);

// ---------------------------------------------------------------------------
// PILLAR 1: Numerak Pure-Integer Substrate Audit
// ---------------------------------------------------------------------------
function auditNumerakSubstrate() {
  const cfg = GLOAT16_UNIFORM_252;
  const one = gloatOne(cfg);
  const phiCode = encodeGloat(PHI, cfg);
  const invPhiCode = encodeGloat(1 / PHI, cfg);
  const recipPhiCode = gloatRecip(phiCode, cfg);
  const mulPhiInvPhi = gloatMul(phiCode, invPhiCode, cfg);

  // Verify Q16.16 Gaussian fixed points (1 << 16 = 65536)
  const Q16 = 65536;
  const q16Checks = {
    phiPlus1: phiPlusQ16(1 * Q16),           // exact +1.0 -> 65536
    phiMinus1: phiMinusQ16(1 * Q16),         // exact -2.0 -> -131072
    phiMinus2: phiMinusQ16(2 * Q16),         // exact -1.0 -> -65536
    phiPlus2: phiPlusQ16(2 * Q16),           // exact (1-C)*65536 = 44058
    phiMinus4: phiMinusQ16(4 * Q16)          // exact -C*65536 = -21478
  };

  // Quantize L_7 = {0, 3, 5, 8, 10, 13} / 13 into GLOAT16_UNIFORM_252 and UProb8
  const L7 = [0, 3, 5, 8, 10, 13];
  const l7Quant = L7.map((w) => {
    const frac = w / 13;
    const g16 = encodeGloat(frac, cfg);
    const dec = decodeGloat(g16, cfg);
    const kOff = g16 === 0 ? -Infinity : (g16 - cfg.quarter);
    const up8 = w === 0 ? 0 : encodeUProb8(frac, 3);
    return {
      weight: w,
      norm: Number(frac.toFixed(6)),
      gloat16Hex: '0x' + g16.toString(16).padStart(4, '0'),
      gloat16Code: g16,
      sub252Offset: kOff,
      decoded: Number(dec.toFixed(6)),
      relErr: frac === 0 ? 0 : Number((Math.abs(dec - frac) / frac).toExponential(3)),
      uprob8: up8,
      uprob8Dec: w === 0 ? 0 : Number(decodeUProb8(up8, 3).toFixed(6))
    };
  });

  // Verify strict monotonicity under gloatCmp
  let strictOrderOk = true;
  for (let i = 0; i + 1 < l7Quant.length; i++) {
    if (gloatCmp(l7Quant[i].gloat16Code, l7Quant[i + 1].gloat16Code, cfg) !== -1) {
      strictOrderOk = false;
    }
  }

  return {
    gloat252: {
      P: cfg.P,
      GLOAT_GLOG_SUB,
      quarter: cfg.quarter,
      half: cfg.half,
      maxPosOffset: cfg.maxPosOffset,
      phiCode,
      invPhiCode,
      recipMatchesInvPhi: recipPhiCode === invPhiCode,
      mulPhiInvPhiEqualsOne: mulPhiInvPhi === one,
      regularSubRungsQ16Len: GLOAT16_REGULAR.subRungsQ16 ? GLOAT16_REGULAR.subRungsQ16.length : 0
    },
    q16Checks,
    qcspConstants: {
      QCSP_BIAS_CLAMP_FIB10,
      KNUTH_GOLDEN_HASH_32: '0x' + KNUTH_GOLDEN_HASH_32.toString(16).toUpperCase(),
      KLEENE3
    },
    l7Quant,
    strictOrderOk
  };
}

// ---------------------------------------------------------------------------
// PILLAR 2: Pure Golden Boolean Logic (B_phi) Exhaustive Proofs
// ---------------------------------------------------------------------------
function verifyGoldenBooleanLogic() {
  // --- Family 1: Golden Min-Max-Complement Algebra (Kleene-phi De Morgan Lattice) ---
  function testKleenePhiLattice(name, values, Fk, tauLow, tauHigh) {
    const valSet = new Set(values);
    const neg = (x) => Fk - x;
    const and = (x, y) => (x < y ? x : y);
    const or = (x, y) => (x > y ? x : y);
    const impKD = (x, y) => or(neg(x), y);
    const impLuk = (x, y) => {
      const s = Fk - x + y;
      return s < Fk ? s : Fk;
    };
    const impZeck11 = (x, y) => or(neg(x), neg(y));

    let closed = true;
    let involutionOk = true;
    let commutativeOk = true;
    let idempotentOk = true;
    let absorptionOk = true;
    let deMorganOk = true;
    let kleeneNormalOk = true;
    let associativeOk = true;
    let distributiveOk = true;
    let crispBooleanOk = true;

    // KLEENE3 threshold collapse homomorphisms:
    // Mode A (strict outer): x < tauLow -> 0 (REFUTED), tauLow <= x <= tauHigh -> 1 (INCONCLUSIVE), x > tauHigh -> 2 (CONFIRMED)
    // Mode B (non-strict split): x <= tauLow -> 0, tauLow < x < tauHigh -> 1, x >= tauHigh -> 2
    const projStrict = (x) => (x < tauLow ? 0 : x > tauHigh ? 2 : 1);
    const projSplit = (x) => (x <= tauLow ? 0 : x >= tauHigh ? 2 : 1);
    const k3Neg = (a) => 2 - a;
    const k3And = (a, b) => (a < b ? a : b);
    const k3Or = (a, b) => (a > b ? a : b);
    let kleene3StrictHomOk = true;
    let kleene3SplitHomOk = true;

    const n = values.length;
    for (let i = 0; i < n; i++) {
      const x = values[i];
      const nx = neg(x);
      if (!valSet.has(nx)) closed = false;
      if (neg(nx) !== x) involutionOk = false;
      if (and(x, x) !== x || or(x, x) !== x) idempotentOk = false;
      if (projStrict(nx) !== k3Neg(projStrict(x))) kleene3StrictHomOk = false;
      if (projSplit(nx) !== k3Neg(projSplit(x))) kleene3SplitHomOk = false;

      for (let j = 0; j < n; j++) {
        const y = values[j];
        if (!valSet.has(and(x, y)) || !valSet.has(or(x, y))) closed = false;
        if (and(x, y) !== and(y, x) || or(x, y) !== or(y, x)) commutativeOk = false;
        if (and(x, or(x, y)) !== x || or(x, and(x, y)) !== x) absorptionOk = false;
        if (neg(and(x, y)) !== or(neg(x), neg(y))) deMorganOk = false;
        if (neg(or(x, y)) !== and(neg(x), neg(y))) deMorganOk = false;
        if (and(x, neg(x)) > or(y, neg(y))) kleeneNormalOk = false;

        if (
          projStrict(and(x, y)) !== k3And(projStrict(x), projStrict(y)) ||
          projStrict(or(x, y)) !== k3Or(projStrict(x), projStrict(y))
        ) kleene3StrictHomOk = false;
        if (
          projSplit(and(x, y)) !== k3And(projSplit(x), projSplit(y)) ||
          projSplit(or(x, y)) !== k3Or(projSplit(x), projSplit(y))
        ) kleene3SplitHomOk = false;

        // Verify crisp restriction {0, Fk}
        if ((x === 0 || x === Fk) && (y === 0 || y === Fk)) {
          const bx = x === Fk ? 1 : 0;
          const by = y === Fk ? 1 : 0;
          if ((and(x, y) === Fk ? 1 : 0) !== (bx & by)) crispBooleanOk = false;
          if ((or(x, y) === Fk ? 1 : 0) !== (bx | by)) crispBooleanOk = false;
          if ((neg(x) === Fk ? 1 : 0) !== (bx ^ 1)) crispBooleanOk = false;
          if ((impKD(x, y) === Fk ? 1 : 0) !== ((bx ^ 1) | by)) crispBooleanOk = false;
          if ((impLuk(x, y) === Fk ? 1 : 0) !== ((bx ^ 1) | by)) crispBooleanOk = false;
          if ((impZeck11(x, y) === Fk ? 1 : 0) !== (1 - (bx & by))) crispBooleanOk = false;
        }

        for (let k = 0; k < n; k++) {
          const z = values[k];
          if (and(and(x, y), z) !== and(x, and(y, z))) associativeOk = false;
          if (or(or(x, y), z) !== or(x, or(y, z))) associativeOk = false;
          if (and(x, or(y, z)) !== or(and(x, y), and(x, z))) distributiveOk = false;
          if (or(x, and(y, z)) !== and(or(x, y), or(x, z))) distributiveOk = false;
        }
      }
    }

    return {
      name,
      cardinality: n,
      Fk,
      thresholds: [tauLow, tauHigh],
      pairsChecked: n * n,
      triplesChecked: n * n * n,
      closed,
      involutionOk,
      commutativeOk,
      associativeOk,
      idempotentOk,
      absorptionOk,
      distributiveOk,
      deMorganOk,
      kleeneNormalOk,
      kleene3StrictHomOk,
      kleene3SplitHomOk,
      crispBooleanOk
    };
  }

  // Raw Fibonacci strata check (showing non-closure on unclosed {0,1,2,3,5,8,13})
  const rawFib7 = [0, 1, 2, 3, 5, 8, 13];
  const rawMissingComplements = rawFib7.filter((x) => !rawFib7.includes(13 - x)).map((x) => ({ x, comp: 13 - x }));

  const kleeneCoreK7 = testKleenePhiLattice('K_7 (Golden Core)', [0, 5, 8, 13], 13, 5, 8);
  const fibClosedL7 = testKleenePhiLattice('L_7~ (Complement-Closed Fib)', [0, 3, 5, 8, 10, 13], 13, 5, 8);
  const fullL7 = testKleenePhiLattice('L_7^full ({0..13})', Array.from({ length: 14 }, (_, i) => i), 13, 5, 8);
  const fullL10 = testKleenePhiLattice('L_10^full ({0..55})', Array.from({ length: 56 }, (_, i) => i), 55, 21, 34);

  // --- Family 2: Pure-Gloat Multiplicative / Log-Sum Golden Logic (GLOAT16_UNIFORM_252) ---
  const cfg = GLOAT16_UNIFORM_252;
  const ONE = gloatOne(cfg); // 16384 = 0x4000

  // Pure-integer Gloat conjunction: literally 1 integer addition of offsets k_a + k_b!
  const gAnd = (ua, ub) => {
    if (ua === 0 || ub === 0) return 0;
    const ka = ua - ONE; // <= 0 for x in (0, 1]
    const kb = ub - ONE;
    const kOut = ka + kb;
    return kOut <= -cfg.maxPosOffset ? 1 : (ONE + kOut) | 0;
  };
  // Pure-integer Q16.16 Gloat negation: 1 - x = gloatSub(ONE, u, cfg)
  const gNegQ16 = (u) => {
    if (u === 0) return ONE;
    if (u === ONE) return 0;
    return gloatSub(ONE, u, cfg);
  };
  const gOrQ16 = (ua, ub) => gNegQ16(gAnd(gNegQ16(ua), gNegQ16(ub)));
  // Pure-integer Goguen residuated implication: 1 integer subtraction of offsets!
  const gImpGoguen = (ua, ub) => {
    if (ua === 0 || ua <= ub) return ONE;
    if (ub === 0) return 0;
    const kOut = ub - ua; // <= 0
    return (ONE + kOut) | 0;
  };
  // Pure-integer Zeckendorf '11'-implication: ua =>_G neg(ub)
  const gImpZeck11 = (ua, ub) => gImpGoguen(ua, gNegQ16(ub));

  // Test across L_7~ quantized into GLOAT16_UNIFORM_252 and full L_7^full
  const latticeVals = [0, 3, 5, 8, 10, 13];
  const gCodes = latticeVals.map((w) => encodeGloat(w / 13, cfg));
  // Exact complementary index pairing on symmetric L_7~ (0<->13, 3<->10, 5<->8)
  const exactCompMap = new Map();
  for (let i = 0; i < gCodes.length; i++) {
    exactCompMap.set(gCodes[i], gCodes[gCodes.length - 1 - i]);
  }
  const gNegExact = (u) => exactCompMap.get(u);
  const gOrExact = (ua, ub) => {
    const na = gNegExact(ua);
    const nb = gNegExact(ub);
    // Dual co-norm mapped back onto exact lattice or Gloat
    return gNegQ16(gAnd(na, nb));
  };

  let gCommutativeOk = true;
  let gAssociativeOk = true;
  let gMonotoneOk = true;
  let gIdentityOk = true;
  let gModusPonensExact = true;
  let gCrispBooleanOk = true;
  let maxInvolutionSubRungErr = 0;
  let maxDeMorganSubRungErr = 0;
  let deMorganExactOnCrisp = true;
  let zeck11ForbidsBothTrue = true;
  let zeck11AllowsGoldenPair = true;

  for (let i = 0; i < gCodes.length; i++) {
    const a = gCodes[i];
    if (gAnd(a, ONE) !== a || gAnd(a, 0) !== 0) gIdentityOk = false;
    const nnA = gNegQ16(gNegQ16(a));
    const invErr = Math.abs(nnA - a);
    if (invErr > maxInvolutionSubRungErr) maxInvolutionSubRungErr = invErr;

    for (let j = 0; j < gCodes.length; j++) {
      const b = gCodes[j];
      if (gAnd(a, b) !== gAnd(b, a)) gCommutativeOk = false;
      if (gOrQ16(a, b) !== gOrQ16(b, a)) gCommutativeOk = false;

      // Check Modus Ponens exactness: a * (a =>_G b) === min(a, b)
      const lhsMP = gAnd(a, gImpGoguen(a, b));
      const rhsMP = a < b ? a : b;
      if (lhsMP !== rhsMP) gModusPonensExact = false;

      // De Morgan residual in Gloat sub252 sub-rungs
      const dmLhs = gNegQ16(gAnd(a, b));
      const dmRhs = gOrQ16(gNegQ16(a), gNegQ16(b));
      const dmErr = Math.abs(dmLhs - dmRhs);
      if (dmErr > maxDeMorganSubRungErr) maxDeMorganSubRungErr = dmErr;

      // Monotonicity of gAnd
      if (j + 1 < gCodes.length) {
        const bNext = gCodes[j + 1];
        if (gAnd(a, b) > gAnd(a, bNext)) gMonotoneOk = false;
      }

      // Crisp Boolean {0, ONE}
      if ((a === 0 || a === ONE) && (b === 0 || b === ONE)) {
        const ba = a === ONE ? 1 : 0;
        const bb = b === ONE ? 1 : 0;
        if ((gAnd(a, b) === ONE ? 1 : 0) !== (ba & bb)) gCrispBooleanOk = false;
        if ((gOrQ16(a, b) === ONE ? 1 : 0) !== (ba | bb)) gCrispBooleanOk = false;
        if ((gImpGoguen(a, b) === ONE ? 1 : 0) !== ((ba ^ 1) | bb)) gCrispBooleanOk = false;
        if ((gImpZeck11(a, b) === ONE ? 1 : 0) !== (1 - (ba & bb))) gCrispBooleanOk = false;
        if (dmLhs !== dmRhs) deMorganExactOnCrisp = false;
      }

      for (let k = 0; k < gCodes.length; k++) {
        const c = gCodes[k];
        if (gAnd(gAnd(a, b), c) !== gAnd(a, gAnd(b, c))) gAssociativeOk = false;
      }
    }
  }

  // Also check exact De Morgan identity on dual co-norm when negation is exact complement-map on L_7~
  // Note: for general continuous Gloat codes u in (0, 1], define co-norm as neg(neg(u) * neg(v))
  // and check across ALL 14 elements of L_7^full!
  const fullG7 = Array.from({ length: 14 }, (_, w) => encodeGloat(w / 13, cfg));
  let fullMaxInvErr = 0;
  let fullMaxDmErr = 0;
  let fullMpExact = true;
  for (let i = 0; i < fullG7.length; i++) {
    const a = fullG7[i];
    const invErr = Math.abs(gNegQ16(gNegQ16(a)) - a);
    if (invErr > fullMaxInvErr) fullMaxInvErr = invErr;
    for (let j = 0; j < fullG7.length; j++) {
      const b = fullG7[j];
      const dmErr = Math.abs(gNegQ16(gAnd(a, b)) - gOrQ16(gNegQ16(a), gNegQ16(b)));
      if (dmErr > fullMaxDmErr) fullMaxDmErr = dmErr;
      if (gAnd(a, gImpGoguen(a, b)) !== (a < b ? a : b)) fullMpExact = false;
    }
  }

  // Zeckendorf '11'-implication checks:
  // (1, 1) -> 0 (REFUTED)
  if (gImpZeck11(ONE, ONE) !== 0) zeck11ForbidsBothTrue = false;
  // (8/13, 5/13): 8/13 =>_G neg(5/13) = 8/13 =>_G 8/13 = ONE (CONFIRMED!)
  const code8 = encodeGloat(8 / 13, cfg);
  const code5 = encodeGloat(5 / 13, cfg);
  const zeck85 = gImpZeck11(code8, code5);
  // Check within 1 sub252 rung of ONE (since 1 - 5/13 = 8/13)
  if (Math.abs(zeck85 - ONE) > 2) zeck11AllowsGoldenPair = false;
  const zeck88 = gImpZeck11(code8, code8); // 8/13 =>_G 5/13 -> penalized by ~1 Golden octave (~250 sub-rungs)

  // Measure pure-i32 Golden Boolean Logic throughput (1M ops)
  const benchN = 1000000;
  const t0 = performance.now();
  let acc = 0;
  for (let i = 0; i < benchN; i++) {
    const a = gCodes[i % 6];
    const b = gCodes[(i * 5 + 1) % 6];
    const conj = gAnd(a, b);
    const imp = gImpGoguen(a, b);
    acc = (acc + conj + imp) | 0;
  }
  const t1 = performance.now();
  const pureI32NsPerOp = ((t1 - t0) * 1e6) / (benchN * 2);

  void gNegExact;
  void gOrExact;

  return {
    rawFib7MissingComplements: rawMissingComplements,
    family1: [kleeneCoreK7, fibClosedL7, fullL7, fullL10],
    family2: {
      l7Closed: {
        codes: gCodes,
        gCommutativeOk,
        gAssociativeOk,
        gMonotoneOk,
        gIdentityOk,
        gModusPonensExact,
        gCrispBooleanOk,
        deMorganExactOnCrisp,
        maxInvolutionSubRungErr,
        maxDeMorganSubRungErr,
        zeck11ForbidsBothTrue,
        zeck11AllowsGoldenPair,
        zeck85Code: zeck85,
        zeck85SubRungDeltaFromOne: zeck85 - ONE,
        zeck88Code: zeck88,
        zeck88SubRungDeltaFromOne: zeck88 - ONE
      },
      l7Full14: {
        pairsChecked: 14 * 14,
        fullMaxInvErrSubRungs: fullMaxInvErr,
        fullMaxDmErrSubRungs: fullMaxDmErr,
        fullMpExact
      },
      pureI32NsPerOp: Number(pureI32NsPerOp.toFixed(2)),
      checksumSink: acc
    }
  };
}

// ---------------------------------------------------------------------------
// PILLAR 3: Golden Quantum Bands & 4-Variant Benchmarks
// ---------------------------------------------------------------------------

/**
 * Partition indices [0 .. count-1] into nested Fibonacci Quantum Bands:
 * B_0 (size 1), B_1 (size 2), B_2 (size 3), B_3 (size 5), B_4 (size 8), B_5 (size 13), B_6 (size 21), ...
 */
function buildFibonacciBandBounds(count) {
  const bands = [];
  let start = 0;
  let fIdx = 2; // F_2=1, F_3=2, F_4=3, F_5=5, F_6=8, F_7=13, F_8=21, F_9=34, F_10=55
  while (start < count) {
    const width = FIBS[Math.min(fIdx, FIBS.length - 1)];
    const end = Math.min(count, start + width);
    bands.push({ bandIdx: bands.length, start, end, size: end - start });
    start = end;
    fIdx++;
  }
  return bands;
}

// ===========================================================================
// WORKLOAD A: Structured Asymmetric k-SAT (N = 20, 34, 55, 89, 120)
// ===========================================================================
function generateStructuredAsymmetricKSAT(numVars, seed) {
  const rng = makeRng(seed);
  const bands = buildFibonacciBandBounds(numVars);
  const varBand = new Int32Array(numVars);
  for (const b of bands) {
    for (let v = b.start; v < b.end; v++) varBand[v] = b.bandIdx;
  }

  // Planted asymmetric witness: inner Fibonacci bands favor golden polarity (~61.8% 1s with Zeckendorf coupling)
  const witness = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) {
    witness[v] = rng.nextPermille() < 618 ? 1 : 0;
    if (v > 0 && witness[v - 1] === 1 && witness[v] === 1 && rng.nextPermille() < 750) {
      witness[v] = 0; // strong Zeckendorf-like '11'-avoidance correlation
    }
  }

  const clauses = [];
  const clauseBands = [];

  // 1. Inner-band Fibonacci backbone 2-clauses (asymmetric '11' exclusions & golden implications)
  for (let i = 0; i < numVars - 1; i++) {
    if (witness[i] === 0 || witness[i + 1] === 0) {
      // (-x_i v -x_{i+1}) satisfied by witness
      clauses.push(new Int32Array([-(i + 1), -(i + 2)]));
      clauseBands.push(Math.min(6, varBand[i]));
    }
  }

  // 2. Band-coupled asymmetric 3-SAT clauses (~3.85 * N) anchored toward inner Fibonacci shells
  const target3 = Math.round(numVars * 3.85);
  for (let c = 0; c < target3; c++) {
    // Pick v0 from inner-biased Fibonacci band distribution, v1, v2 across bands
    const b0 = Math.min(bands.length - 1, Math.floor(Math.abs(rng.nextFloat() * rng.nextFloat()) * bands.length));
    const bandObj = bands[b0];
    const v0 = bandObj.start + rng.nextInt(bandObj.size);
    let v1 = rng.nextInt(numVars);
    while (v1 === v0) v1 = rng.nextInt(numVars);
    let v2 = rng.nextInt(numVars);
    while (v2 === v0 || v2 === v1) v2 = rng.nextInt(numVars);

    const vs = [v0, v1, v2];
    const lits = new Int32Array(3);
    // Construct clause satisfied by witness, with asymmetric sign bias on inner variables
    let satCount = 0;
    for (let k = 0; k < 3; k++) {
      const v = vs[k];
      // Bias toward negative literal if witness[v]===0, positive if witness[v]===1 ~70% of the time
      const wantSat = rng.nextPermille() < (k === 0 ? 520 : 420);
      const sign = wantSat ? (witness[v] === 1 ? 1 : -1) : (witness[v] === 1 ? -1 : 1);
      if ((sign > 0 && witness[v] === 1) || (sign < 0 && witness[v] === 0)) satCount++;
      lits[k] = sign * (v + 1);
    }
    if (satCount === 0) {
      // Flip one literal to ensure planted witness satisfies the clause
      const pick = rng.nextInt(3);
      lits[pick] = -lits[pick];
    }
    clauses.push(lits);
    clauseBands.push(Math.min(6, Math.min(varBand[v0], varBand[v1], varBand[v2])));
  }

  // 3. Coupled 4-clauses across adjacent Fibonacci bands (~0.45 * N)
  const target4 = Math.round(numVars * 0.45);
  for (let c = 0; c < target4; c++) {
    const picked = [];
    while (picked.length < 4) {
      const v = rng.nextInt(numVars);
      if (!picked.includes(v)) picked.push(v);
    }
    const lits = new Int32Array(4);
    let satCount = 0;
    for (let k = 0; k < 4; k++) {
      const v = picked[k];
      const sign = rng.nextPermille() < 500 ? 1 : -1;
      if ((sign > 0 && witness[v] === 1) || (sign < 0 && witness[v] === 0)) satCount++;
      lits[k] = sign * (v + 1);
    }
    if (satCount === 0) {
      const pick = rng.nextInt(4);
      lits[pick] = -lits[pick];
    }
    clauses.push(lits);
    clauseBands.push(Math.min(6, varBand[picked[0]]));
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

// --- V1: Standard Float/Linear WalkSAT + DPLL Baseline ---
function solveSatBaseline(instance, adj, { seed = 1, maxFlips = 8000 } = {}) {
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
      const v = lit > 0 ? lit - 1 : -lit - 1;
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
      const v = lit > 0 ? lit - 1 : -lit - 1;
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
    } else if (rng.nextFloat() < 0.48) {
      const pickLit = cl[rng.nextInt(cl.length)];
      chosenV = pickLit > 0 ? pickLit - 1 : -pickLit - 1;
    } else {
      chosenV = bestV;
    }

    // Flip chosenV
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
  const totalOps = flips + evals + propagations;
  return {
    solved: unsatList.length === 0,
    flips,
    evals,
    propagations,
    integerOps,
    floatOps,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- V2: Float-Exp Golden-Band Asymmetric Solver ---
function solveSatFloatExpGoldenBand(instance, adj, { seed = 1, maxFlips = 8000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses, clauseBands } = instance;
  const { posOcc, negOcc } = adj;
  const rng = makeRng(seed);

  let evals = 0;
  let integerOps = 0;
  let floatOps = 0;
  let propagations = 0;

  // 1. Float Golden Jeroslow-Wang scores via Math.pow(PHI, -|c|) + band priority
  const posJW = new Float64Array(numVars);
  const negJW = new Float64Array(numVars);
  const clWeights = new Float64Array(clauses.length);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    const w = Math.pow(PHI, -cl.length) * Math.pow(PHI, 6 - clauseBands[ci]);
    floatOps += 2;
    clWeights[ci] = w;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      if (lit > 0) posJW[lit - 1] += w;
      else negJW[-lit - 1] += w;
      floatOps++;
      evals++;
    }
  }

  // Asymmetric Golden initialization + unit propagation pass
  const x = new Uint8Array(numVars);
  const locked = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) {
    const pProb = 1 / (1 + Math.exp(-(posJW[v] - negJW[v]) * 0.25));
    floatOps += 2;
    x[v] = rng.nextFloat() < pProb ? 1 : 0;
  }

  // Propagate unit / 2-clause golden implications inside inner bands
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    if (cl.length === 2 && clauseBands[ci] <= 3) {
      const l0 = cl[0], l1 = cl[1];
      const v0 = Math.abs(l0) - 1, v1 = Math.abs(l1) - 1;
      const s0 = (l0 > 0 && x[v0] === 1) || (l0 < 0 && x[v0] === 0);
      const s1 = (l1 > 0 && x[v1] === 1) || (l1 < 0 && x[v1] === 0);
      if (!s0 && !s1) {
        if (!locked[v1] && posJW[v1] + negJW[v1] <= posJW[v0] + negJW[v0]) {
          x[v1] = l1 > 0 ? 1 : 0;
          locked[v1] = 1;
          propagations++;
        } else if (!locked[v0]) {
          x[v0] = l0 > 0 ? 1 : 0;
          locked[v0] = 1;
          propagations++;
        }
      }
    }
  }

  const satCounts = new Int32Array(clauses.length);
  const unsatList = [];
  const unsatPos = new Int32Array(clauses.length).fill(-1);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    let s = 0;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = lit > 0 ? lit - 1 : -lit - 1;
      if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) s++;
      evals++;
    }
    satCounts[ci] = s;
    if (s === 0) {
      unsatPos[ci] = unsatList.length;
      unsatList.push(ci);
    }
  }

  // Progressive Fibonacci Band-Focused WalkSAT with Math.exp Boltzmann scoring
  let flips = 0;
  const candBuf = new Float64Array(8);
  while (unsatList.length > 0 && flips < maxFlips) {
    // Pick highest-energy (lowest band index) unsat clause among small Fibonacci sample of 3
    let ci = unsatList[rng.nextInt(unsatList.length)];
    let bestBand = clauseBands[ci];
    for (let s = 0; s < 2 && unsatList.length > 1; s++) {
      const candCi = unsatList[rng.nextInt(unsatList.length)];
      if (clauseBands[candCi] < bestBand) {
        ci = candCi;
        bestBand = clauseBands[candCi];
      }
    }

    const cl = clauses[ci];
    let freebieV = -1;
    let weightSum = 0;

    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = lit > 0 ? lit - 1 : -lit - 1;
      const curTrueList = x[v] === 1 ? posOcc[v] : negOcc[v];
      const oppTrueList = x[v] === 1 ? negOcc[v] : posOcc[v];
      let brkW = 0;
      let mkW = 0;
      for (let j = 0; j < curTrueList.length; j++) {
        const cIdx = curTrueList[j];
        if (satCounts[cIdx] === 1) brkW += clWeights[cIdx];
        evals++;
      }
      for (let j = 0; j < oppTrueList.length; j++) {
        const cIdx = oppTrueList[j];
        if (satCounts[cIdx] === 0) mkW += clWeights[cIdx];
        evals++;
      }
      if (brkW === 0) {
        freebieV = v;
        break;
      }
      // Expensive transcendental Boltzmann exponential per literal evaluation
      const deltaE = (brkW - 0.35 * mkW) * 0.25;
      const boltz = Math.exp(-Math.min(20, Math.max(-20, deltaE)));
      floatOps += 4;
      candBuf[k] = boltz;
      weightSum += boltz;
    }

    let chosenV;
    if (freebieV !== -1) {
      chosenV = freebieV;
    } else {
      let r = rng.nextFloat() * weightSum;
      floatOps++;
      let pickedIdx = cl.length - 1;
      for (let k = 0; k < cl.length; k++) {
        r -= candBuf[k];
        if (r <= 0) {
          pickedIdx = k;
          break;
        }
      }
      const lit = cl[pickedIdx];
      chosenV = lit > 0 ? lit - 1 : -lit - 1;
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
  const totalOps = flips + evals + propagations;
  return {
    solved: unsatList.length === 0,
    flips,
    evals,
    propagations,
    integerOps,
    floatOps,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- Precomputed Pure-Integer GLOAT16_UNIFORM_252 Sub-Rung Tables (Zero Float Hot Path) ---
// Maps integer negative sub252 deficit d in [0..2047] -> integer Q12 probability weight floor(4096 * phi^(-d/252))
// Note: built once at module load, queried strictly via Int32Array indexing in hot solver loops!
const GLOAT252_EXP_Q12 = (() => {
  const tbl = new Int32Array(4096);
  for (let d = 0; d < 4096; d++) {
    tbl[d] = Math.max(1, Math.round(4096 * Math.pow(PHI, -d / 252))) | 0;
  }
  return tbl;
})();

// --- V3: Pure-Integer GoldenGloat (GLOAT16_UNIFORM_252) Quantum-Band Solver ---
function solveSatPureGloat252(instance, adj, { seed = 1, maxFlips = 8000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses, clauseBands } = instance;
  const { posOcc, negOcc } = adj;
  const rng = makeRng(seed);

  let evals = 0;
  let integerOps = 0;
  let propagations = 0;

  // 1. Pure-Integer GLOAT16_UNIFORM_252 Golden Jeroslow-Wang scoring (zero Math.exp / Math.pow!)
  // Band b in [0..6] -> octave offset (6 - b) * 252, clause len |c| -> -|c| * 252.
  // Net sub252 glog index = (6 - b - |c|) * 252; mapped via pure Int32Array Fibonacci/Gloat ladder!
  const posJW = new Int32Array(numVars);
  const negJW = new Int32Array(numVars);
  const clWeightsI32 = new Int32Array(clauses.length);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    const sub252Deficit = Math.max(0, (cl.length + clauseBands[ci]) * 252 - 504);
    const w = GLOAT252_EXP_Q12[sub252Deficit < 2048 ? sub252Deficit : 2047];
    clWeightsI32[ci] = w;
    integerOps += 3;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      if (lit > 0) posJW[lit - 1] = (posJW[lit - 1] + w) | 0;
      else negJW[-lit - 1] = (negJW[-lit - 1] + w) | 0;
      integerOps++;
      evals++;
    }
  }

  // Pure-integer Golden initialization via integer GLOAT252 threshold
  const x = new Uint8Array(numVars);
  const locked = new Uint8Array(numVars);
  for (let v = 0; v < numVars; v++) {
    const diff = (posJW[v] - negJW[v]) | 0;
    // Map diff into GLOAT252 sub-rung shift around 500 permille without floats
    const absD = diff < 0 ? -diff : diff;
    const step = (absD >> 4) < 1008 ? (absD >> 4) : 1008;
    const sigQ12 = diff >= 0 ? (4096 - (GLOAT252_EXP_Q12[step] >> 1)) : (GLOAT252_EXP_Q12[step] >> 1);
    x[v] = (rng.nextU32() & 4095) < sigQ12 ? 1 : 0;
    integerOps += 4;
  }

  // Pure-integer Fibonacci band 2-clause propagation
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    if (cl.length === 2 && clauseBands[ci] <= 3) {
      const l0 = cl[0], l1 = cl[1];
      const v0 = (l0 > 0 ? l0 : -l0) - 1;
      const v1 = (l1 > 0 ? l1 : -l1) - 1;
      const s0 = (l0 > 0 && x[v0] === 1) || (l0 < 0 && x[v0] === 0);
      const s1 = (l1 > 0 && x[v1] === 1) || (l1 < 0 && x[v1] === 0);
      if (!s0 && !s1) {
        if (!locked[v1] && (posJW[v1] + negJW[v1]) <= (posJW[v0] + negJW[v0])) {
          x[v1] = l1 > 0 ? 1 : 0;
          locked[v1] = 1;
          propagations++;
        } else if (!locked[v0]) {
          x[v0] = l0 > 0 ? 1 : 0;
          locked[v0] = 1;
          propagations++;
        }
        integerOps += 2;
      }
    }
  }

  const satCounts = new Int32Array(clauses.length);
  const unsatList = [];
  const unsatPos = new Int32Array(clauses.length).fill(-1);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    let s = 0;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = lit > 0 ? lit - 1 : -lit - 1;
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
  const candBufI32 = new Int32Array(8);
  while (unsatList.length > 0 && flips < maxFlips) {
    let ci = unsatList[rng.nextInt(unsatList.length)];
    let bestBand = clauseBands[ci];
    for (let s = 0; s < 2 && unsatList.length > 1; s++) {
      const candCi = unsatList[rng.nextInt(unsatList.length)];
      if (clauseBands[candCi] < bestBand) {
        ci = candCi;
        bestBand = clauseBands[candCi];
      }
    }

    const cl = clauses[ci];
    let freebieV = -1;
    let weightSum = 0;

    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = lit > 0 ? lit - 1 : -lit - 1;
      const curTrueList = x[v] === 1 ? posOcc[v] : negOcc[v];
      const oppTrueList = x[v] === 1 ? negOcc[v] : posOcc[v];
      let brkW = 0;
      let mkW = 0;
      for (let j = 0; j < curTrueList.length; j++) {
        const cIdx = curTrueList[j];
        if (satCounts[cIdx] === 1) brkW = (brkW + clWeightsI32[cIdx]) | 0;
        evals++;
      }
      for (let j = 0; j < oppTrueList.length; j++) {
        const cIdx = oppTrueList[j];
        if (satCounts[cIdx] === 0) mkW = (mkW + clWeightsI32[cIdx]) | 0;
        evals++;
      }
      if (brkW === 0) {
        freebieV = v;
        break;
      }
      // Pure-integer GLOAT16_UNIFORM_252 sub-rung shift lookup (0 floats, 0 exp!)
      // Net energy scaled into sub252 index by right-shift >> 3
      const netE = (brkW - (mkW >> 2)) >> 4;
      const idx = netE < 0 ? 0 : netE > 2047 ? 2047 : netE;
      const wGloat = GLOAT252_EXP_Q12[idx];
      candBufI32[k] = wGloat;
      weightSum = (weightSum + wGloat) | 0;
      integerOps += 4;
    }

    let chosenV;
    if (freebieV !== -1) {
      chosenV = freebieV;
    } else {
      let r = rng.nextInt(weightSum > 0 ? weightSum : 1);
      let pickedIdx = cl.length - 1;
      for (let k = 0; k < cl.length; k++) {
        r -= candBufI32[k];
        if (r < 0) {
          pickedIdx = k;
          break;
        }
      }
      const lit = cl[pickedIdx];
      chosenV = lit > 0 ? lit - 1 : -lit - 1;
      integerOps += 3;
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
  const totalOps = flips + evals + propagations;
  return {
    solved: unsatList.length === 0,
    flips,
    evals,
    propagations,
    integerOps,
    floatOps: 0,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- V4: Golden QCSP Multi-Band / Band-Zoom Solver (Numerak GoldenQCSPSolverCPU) ---
function solveSatQcspBandZoom(instance, adj, { seed = 1, maxFlips = 8000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, clauses, clauseBands } = instance;
  const { posOcc, negOcc } = adj;
  const rng = makeRng(seed);

  let flips = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;

  // Compute pure-integer Tier-1 biases clamped to [-55, +55] (QCSP_BIAS_CLAMP_FIB10)
  const posJW = new Int32Array(numVars);
  const negJW = new Int32Array(numVars);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    const b = clauseBands[ci];
    const w = FIB_LADDER[Math.max(0, Math.min(8, 8 - b - (cl.length - 2)))];
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      if (lit > 0) posJW[lit - 1] += w;
      else negJW[-lit - 1] += w;
      evals++;
      integerOps++;
    }
  }

  const x = new Uint8Array(numVars);
  // Multi-Band GoldenQCSPSolverCPU window evaluation (max 55 axes per window <= extended64 64-axis cap)
  const winSize = Math.min(55, numVars);
  const extended = winSize > 32;
  const solver = new GoldenQCSPSolverCPU({
    extendedCapacity: extended,
    maxPairAxes: Math.min(12, winSize),
    wMarginal: 12,
    wPair: 10,
    wExplore: 14,
    wRecourse: 10
  });
  const L = solver.layout;

  // Slide / zoom across Fibonacci windows covering 0..numVars
  for (let winStart = 0; winStart < numVars; winStart += winSize) {
    const wLen = Math.min(winSize, numVars - winStart);
    solver.table.fill(0);

    // Imprint Tier-1 Fibonacci unary biases clamped at +-55
    for (let a = 0; a < wLen; a++) {
      const v = winStart + a;
      const net = posJW[v] - negJW[v];
      const b1 = Math.max(-QCSP_BIAS_CLAMP_FIB10, Math.min(QCSP_BIAS_CLAMP_FIB10, net >> 4));
      solver.table[L.offMarginal + a * L.maxChannels + 1] = b1;
      solver.table[L.offMarginal + a * L.maxChannels + 0] = -b1;
      integerOps += 4;
    }

    // Imprint Tier-3 pairwise 2-clause exclusions (-48) inside window via Knuth 0x9E3779B1 hash
    for (let ci = 0; ci < clauses.length; ci++) {
      const cl = clauses[ci];
      if (cl.length !== 2) continue;
      const v0 = Math.abs(cl[0]) - 1;
      const v1 = Math.abs(cl[1]) - 1;
      if (v0 >= winStart && v0 < winStart + wLen && v1 >= winStart && v1 < winStart + wLen && v0 !== v1) {
        const a1 = v0 - winStart;
        const a2 = v1 - winStart;
        // Forbidden combination is the negation of both literals
        const f1 = cl[0] > 0 ? 0 : 1;
        const f2 = cl[1] > 0 ? 0 : 1;
        const key = extended ? encodePairKey32(a1, f1, a2, f2, 1) : encodePairKey24(a1, f1, a2, f2, 1);
        if (extended) upsertExtendedHashEntryJS(solver.table, key, -48);
        else upsertGeneralHashEntryJS(solver.table, key, -48);
        integerOps += 4;
      }
    }

    // Generate 16 structured Fibonacci candidates around Tier-1 bias polarity & evaluate via GoldenQCSPSolverCPU
    const cands = [];
    for (let b = 0; b < 16; b++) {
      const chs = new Array(wLen);
      for (let a = 0; a < wLen; a++) {
        const b1 = solver.table[L.offMarginal + a * L.maxChannels + 1];
        const pref = b1 >= 0 ? 1 : 0;
        chs[a] = (b === 0 || (rng.nextPermille() < (b < 8 ? 850 : 650))) ? pref : (pref ^ 1);
      }
      cands.push({ actionClass: b === 0 ? 0 : 2, domAxis: b % wLen, domCh: chs[b % wLen], visits: b, choices: chs });
    }
    const ev = solver.evaluateCandidatesSync(cands, { numAxes: wLen, curRegime: 4, prevAction: 0 });
    let bestIdx = 0;
    for (let b = 1; b < cands.length; b++) {
      if (ev.scores[b] > ev.scores[bestIdx]) bestIdx = b;
    }
    const chosen = cands[bestIdx].choices;
    for (let a = 0; a < wLen; a++) {
      x[winStart + a] = chosen[a];
    }
    propagations += wLen;
    evals += cands.length * wLen;
  }

  // Band-Zoom Local Pure-Integer Repair on residual unsatisfied clauses
  const satCounts = new Int32Array(clauses.length);
  const unsatList = [];
  const unsatPos = new Int32Array(clauses.length).fill(-1);
  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    let s = 0;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = lit > 0 ? lit - 1 : -lit - 1;
      if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) s++;
      evals++;
    }
    satCounts[ci] = s;
    if (s === 0) {
      unsatPos[ci] = unsatList.length;
      unsatList.push(ci);
    }
  }

  while (unsatList.length > 0 && flips < maxFlips) {
    let ci = unsatList[rng.nextInt(unsatList.length)];
    let bestBand = clauseBands[ci];
    for (let s = 0; s < 2 && unsatList.length > 1; s++) {
      const candCi = unsatList[rng.nextInt(unsatList.length)];
      if (clauseBands[candCi] < bestBand) {
        ci = candCi;
        bestBand = clauseBands[candCi];
      }
    }
    const cl = clauses[ci];
    let freebieV = -1;
    let bestV = -1;
    let bestScore = 1e9;
    for (let k = 0; k < cl.length; k++) {
      const lit = cl[k];
      const v = lit > 0 ? lit - 1 : -lit - 1;
      const curTrueList = x[v] === 1 ? posOcc[v] : negOcc[v];
      let brkW = 0;
      for (let j = 0; j < curTrueList.length; j++) {
        const cIdx = curTrueList[j];
        if (satCounts[cIdx] === 1) brkW += FIB_LADDER[Math.max(0, 6 - clauseBands[cIdx])];
        evals++;
      }
      if (brkW === 0) {
        freebieV = v;
        break;
      }
      if (brkW < bestScore) {
        bestScore = brkW;
        bestV = v;
      }
      integerOps++;
    }
    const chosenV = freebieV !== -1 ? freebieV : (rng.nextPermille() < 320 ? (Math.abs(cl[rng.nextInt(cl.length)]) - 1) : bestV);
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
  const totalOps = flips + evals + propagations;
  return {
    solved: unsatList.length === 0,
    flips,
    evals,
    propagations,
    integerOps,
    floatOps: 0,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// ===========================================================================
// WORKLOAD B: Multi-Valued Fibonacci Quantum-Band CSP (N = 20..120, C = 8, 13, 21, 34)
// ===========================================================================
function generateFibonacciMultiValuedCSP(numVars, C, seed) {
  const rng = makeRng(seed);
  const domBands = buildFibonacciBandBounds(C);
  // Partition domain [0..C-1] into Fibonacci value shells:
  // Upper golden attractor shell sits near the upper Fibonacci boundary [C - F_attr .. C - 1]
  // Lower uniform shell [0 .. trapBound - 1] has dense cyclic/trap exclusions!
  const trapSize = Math.max(3, Math.floor(C * 0.618));
  const witness = new Int32Array(numVars);
  const unaryLadder = new Int32Array(numVars * C);

  for (let v = 0; v < numVars; v++) {
    // Witness lies in upper golden band [trapSize .. C-1]
    const wVal = trapSize + rng.nextInt(C - trapSize);
    witness[v] = wVal;
    for (let c = 0; c < C; c++) {
      // Multi-scale Fibonacci unary prior ladder clamped <= 55:
      // Upper golden band gets progressive Fibonacci priors [+5, +8, +13, +21, +34];
      // planted value gets subtle band boost (+5..+21) plus decoy lower traps (+1..+3)
      let bias = 0;
      if (c >= trapSize) {
        const shellRank = Math.min(4, Math.floor(((c - trapSize) * 4) / Math.max(1, C - trapSize)));
        bias = FIB_LADDER[3 + shellRank]; // 5, 8, 13, 21, 34
        if (c === wVal) bias = Math.min(QCSP_BIAS_CLAMP_FIB10, bias + 8);
      } else {
        bias = (c % 3) + 1; // weak flat decoy in lower band
      }
      unaryLadder[v * C + c] = bias;
    }
  }

  // Sparse + Fibonacci-band coupled edge graph (~3.5 edges per variable)
  const edges = []; // { u, v, band }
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
    const u = rng.nextInt(numVars);
    const v = rng.nextInt(numVars);
    addEdge(u, v);
  }

  // Forbid matrix per edge (flat Uint8Array[edges.length * C * C]):
  // - Dense exclusions (65%) inside lower uniform trap [0..trapSize-1]^2 and cross-trap pairs
  // - Sparse exclusions (35%) among off-witness values in upper band
  // - Witness pair (witness[u], witness[v]) is ALWAYS allowed (0)!
  const forbidMat = new Uint8Array(edges.length * C * C);
  const adjEdges = Array.from({ length: numVars }, () => []);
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
        const prob = inTrap ? 680 : crossTrap ? 520 : 320;
        if (rng.nextPermille() < prob) {
          forbidMat[base + cu * C + cv] = 1;
        }
      }
    }
  }

  return {
    numVars,
    C,
    trapSize,
    domBands,
    varBands,
    varBandOf,
    edges,
    adjEdges,
    forbidMat,
    unaryLadder,
    witness
  };
}

// --- CSP V1: Flat Linear Min-Conflicts Baseline ---
function solveCspBaseline(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, edges, adjEdges, forbidMat } = csp;
  const rng = makeRng(seed);

  const assign = new Int32Array(numVars);
  for (let v = 0; v < numVars; v++) assign[v] = rng.nextInt(C);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;
  let floatOps = 0;

  const edgeViol = new Uint8Array(edges.length);
  const conflictVars = [];
  const varConflicts = new Int32Array(numVars);

  for (let ei = 0; ei < edges.length; ei++) {
    const { u, v } = edges[ei];
    const bad = forbidMat[ei * C * C + assign[u] * C + assign[v]];
    evals++;
    if (bad) {
      edgeViol[ei] = 1;
      varConflicts[u]++;
      varConflicts[v]++;
    }
  }
  for (let v = 0; v < numVars; v++) if (varConflicts[v] > 0) conflictVars.push(v);

  let totalViol = 0;
  for (let ei = 0; ei < edges.length; ei++) totalViol += edgeViol[ei];

  while (totalViol > 0 && steps < maxSteps) {
    // Pick random conflicted variable
    let v = rng.nextInt(numVars);
    for (let tries = 0; tries < 8 && varConflicts[v] === 0; tries++) {
      v = rng.nextInt(numVars);
    }
    if (varConflicts[v] === 0) {
      for (let u = 0; u < numVars; u++) {
        if (varConflicts[u] > 0) { v = u; break; }
      }
    }

    let bestC = assign[v];
    let bestConf = 1e9;
    let ties = 0;
    const nbrs = adjEdges[v];
    const randomWalk = rng.nextFloat() < 0.18;
    floatOps++;

    if (randomWalk) {
      bestC = rng.nextInt(C);
    } else {
      for (let c = 0; c < C; c++) {
        let conf = 0;
        for (let j = 0; j < nbrs.length; j++) {
          const { ei, isU, peer } = nbrs[j];
          const cu = isU ? c : assign[peer];
          const cv = isU ? assign[peer] : c;
          conf += forbidMat[ei * C * C + cu * C + cv];
          evals++;
        }
        if (conf < bestConf) {
          bestConf = conf;
          bestC = c;
          ties = 1;
        } else if (conf === bestConf) {
          ties++;
          if (rng.nextInt(ties) === 0) bestC = c;
        }
      }
    }

    if (bestC !== assign[v]) {
      assign[v] = bestC;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? bestC : assign[peer];
        const cv = isU ? assign[peer] : bestC;
        const bad = forbidMat[ei * C * C + cu * C + cv];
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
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

// --- CSP V2: Float-Exp Golden-Band Asymmetric Solver ---
function solveCspFloatExpGoldenBand(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, trapSize, edges, adjEdges, forbidMat, unaryLadder } = csp;
  const rng = makeRng(seed);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;
  let floatOps = 0;

  // Golden-Band initialization using Math.exp over Fibonacci unary priors
  const assign = new Int32Array(numVars);
  const probBuf = new Float64Array(C);
  for (let v = 0; v < numVars; v++) {
    let pSum = 0;
    for (let c = 0; c < C; c++) {
      const p = Math.exp(unaryLadder[v * C + c] * 0.14);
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
      for (let u = 0; u < numVars; u++) {
        if (varConflicts[u] > 0) { v = u; break; }
      }
    }

    const nbrs = adjEdges[v];
    // Zoom into upper Golden Quantum Band first; widen to lower band only if upper band has zero zero-conflict options
    let pSum = 0;
    let minConf = 1e9;
    let minC = assign[v];
    for (let c = trapSize; c < C; c++) {
      let conf = 0;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? c : assign[peer];
        const cv = isU ? assign[peer] : c;
        conf += forbidMat[ei * C * C + cu * C + cv];
        evals++;
      }
      if (conf < minConf) { minConf = conf; minC = c; }
      const energy = conf * 2.5 - unaryLadder[v * C + c] * 0.08;
      const w = Math.exp(-Math.min(20, Math.max(-20, energy)));
      floatOps += 3;
      scoreBuf[c] = w;
      pSum += w;
    }

    let chosen;
    if (minConf === 0 && rng.nextFloat() < 0.80) {
      chosen = minC;
      floatOps++;
    } else if (minConf > 1 && rng.nextFloat() < 0.15) {
      // Widen across full band on stall
      chosen = rng.nextInt(C);
      floatOps++;
      propagations++;
    } else {
      let r = rng.nextFloat() * pSum;
      floatOps++;
      chosen = C - 1;
      for (let c = trapSize; c < C; c++) {
        r -= scoreBuf[c];
        if (r <= 0) { chosen = c; break; }
      }
    }

    if (chosen !== assign[v]) {
      assign[v] = chosen;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? chosen : assign[peer];
        const cv = isU ? assign[peer] : chosen;
        const bad = forbidMat[ei * C * C + cu * C + cv];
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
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

// --- CSP V3: Pure-Integer GoldenGloat (GLOAT16_UNIFORM_252) Quantum-Band Solver ---
function solveCspPureGloat252(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, trapSize, edges, adjEdges, forbidMat, unaryLadder } = csp;
  const rng = makeRng(seed);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;

  // Pure-integer GLOAT252 initialization using Int32Array LUT (zero Math.exp!)
  const assign = new Int32Array(numVars);
  const wBufI32 = new Int32Array(C);
  for (let v = 0; v < numVars; v++) {
    let wSum = 0;
    for (let c = 0; c < C; c++) {
      // Deficit in sub252 units: (55 - bias) * 18
      const deficit = (55 - unaryLadder[v * C + c]) * 18;
      const w = GLOAT252_EXP_Q12[deficit < 0 ? 0 : deficit > 2047 ? 2047 : deficit];
      wBufI32[c] = w;
      wSum = (wSum + w) | 0;
      integerOps += 3;
    }
    let r = rng.nextInt(wSum);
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
      for (let u = 0; u < numVars; u++) {
        if (varConflicts[u] > 0) { v = u; break; }
      }
    }

    const nbrs = adjEdges[v];
    let wSum = 0;
    let minConf = 1e9;
    let minC = assign[v];
    for (let c = trapSize; c < C; c++) {
      let conf = 0;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? c : assign[peer];
        const cv = isU ? assign[peer] : c;
        conf += forbidMat[ei * C * C + cu * C + cv];
        evals++;
      }
      if (conf < minConf) { minConf = conf; minC = c; }
      // Pure-integer GLOAT16_UNIFORM_252 1-add sub-rung energy matching beta = 2.5 nats:
      // 2.5 / ln(phi) * 252 = 1309 sub252 rungs/conflict, 0.08 / ln(phi) * 252 = 42/unary, +1764 shift avoids clamp at conf=0
      const def = (1764 + conf * 1309 - unaryLadder[v * C + c] * 42) | 0;
      const idx = def < 0 ? 0 : def > 4095 ? 4095 : def;
      const w = GLOAT252_EXP_Q12[idx];
      wBufI32[c] = w;
      wSum = (wSum + w) | 0;
      integerOps += 4;
    }

    let chosen;
    if (minConf === 0 && rng.nextPermille() < 800) {
      chosen = minC;
    } else if (minConf > 1 && rng.nextPermille() < 150) {
      chosen = rng.nextInt(C);
      propagations++;
    } else {
      let r = rng.nextInt(wSum > 0 ? wSum : 1);
      chosen = C - 1;
      for (let c = trapSize; c < C; c++) {
        r -= wBufI32[c];
        if (r < 0) { chosen = c; break; }
      }
    }

    if (chosen !== assign[v]) {
      assign[v] = chosen;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? chosen : assign[peer];
        const cv = isU ? assign[peer] : chosen;
        const bad = forbidMat[ei * C * C + cu * C + cv];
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
  const totalOps = steps + evals + propagations;
  return {
    solved: totalViol === 0,
    steps,
    evals,
    propagations,
    integerOps,
    floatOps: 0,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- CSP V4: Golden QCSP Multi-Band / Band-Zoom (Numerak GoldenQCSPSolverCPU + GoldenProcessRunner) ---
function solveCspQcspBandZoom(csp, { seed = 1, maxSteps = 12000 } = {}) {
  const t0 = process.hrtime.bigint();
  const { numVars, C, trapSize, edges, adjEdges, forbidMat, unaryLadder } = csp;
  const rng = makeRng(seed);

  let steps = 0;
  let evals = 0;
  let propagations = 0;
  let integerOps = 0;

  // Use Numerak GoldenQCSPSolverCPU across Fibonacci windows (<= 55 axes, C <= 34 <= 64 channels)
  const assign = new Int32Array(numVars);
  const winSize = Math.min(55, numVars);
  const extended = winSize > 32 || C > 32;
  const solver = new GoldenQCSPSolverCPU({
    extendedCapacity: extended,
    maxPairAxes: Math.min(12, winSize),
    wMarginal: 14,
    wPair: 12,
    wExplore: 10,
    wRecourse: 8
  });
  const L = solver.layout;

  for (let winStart = 0; winStart < numVars; winStart += winSize) {
    const wLen = Math.min(winSize, numVars - winStart);
    solver.table.fill(0);

    // Imprint Tier-1 Fibonacci priors clamped <= 55
    for (let a = 0; a < wLen; a++) {
      const v = winStart + a;
      for (let c = 0; c < C; c++) {
        solver.table[L.offMarginal + a * L.maxChannels + c] = Math.min(QCSP_BIAS_CLAMP_FIB10, unaryLadder[v * C + c]);
      }
    }

    // Imprint intra-window forbidden pairs (-48) into Tier-3 Knuth hash (capped per edge for fast init)
    for (let ei = 0; ei < edges.length; ei++) {
      const { u, v } = edges[ei];
      if (u >= winStart && u < winStart + wLen && v >= winStart && v < winStart + wLen) {
        const a1 = u - winStart;
        const a2 = v - winStart;
        if (a1 < 12 && a2 < 12) {
          const base = ei * C * C;
          for (let c1 = trapSize; c1 < C; c1++) {
            for (let c2 = trapSize; c2 < C; c2++) {
              if (forbidMat[base + c1 * C + c2]) {
                const key = extended ? encodePairKey32(a1, c1, a2, c2, 1) : encodePairKey24(a1, c1, a2, c2, 1);
                if (extended) upsertExtendedHashEntryJS(solver.table, key, -48);
                else upsertGeneralHashEntryJS(solver.table, key, -48);
                integerOps += 2;
              }
            }
          }
        }
      }
    }

    // Generate 16 Fibonacci-band candidates and score via GoldenQCSPSolverCPU
    const cands = [];
    for (let b = 0; b < 16; b++) {
      const chs = new Array(wLen);
      for (let a = 0; a < wLen; a++) {
        chs[a] = trapSize + rng.nextInt(C - trapSize);
      }
      cands.push({ actionClass: b === 0 ? 0 : 2, domAxis: b % wLen, domCh: chs[b % wLen], visits: b, choices: chs });
    }
    const ev = solver.evaluateCandidatesSync(cands, { numAxes: wLen, curRegime: 4, prevAction: 0 });
    let bestIdx = 0;
    for (let b = 1; b < cands.length; b++) {
      if (ev.scores[b] > ev.scores[bestIdx]) bestIdx = b;
    }
    const chosen = cands[bestIdx].choices;
    for (let a = 0; a < wLen; a++) assign[winStart + a] = chosen[a];
    propagations += wLen;
    evals += cands.length * wLen;
  }

  // Band-Zoom Pure-Integer Refinement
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
      for (let u = 0; u < numVars; u++) {
        if (varConflicts[u] > 0) { v = u; break; }
      }
    }

    const nbrs = adjEdges[v];
    let bestC = assign[v];
    let bestScore = 1e9;
    let minConf = 1e9;
    for (let c = trapSize; c < C; c++) {
      let conf = 0;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? c : assign[peer];
        const cv = isU ? assign[peer] : c;
        conf += forbidMat[ei * C * C + cu * C + cv];
        evals++;
      }
      if (conf < minConf) minConf = conf;
      const sc = (conf << 6) - unaryLadder[v * C + c];
      if (sc < bestScore) { bestScore = sc; bestC = c; }
      integerOps += 2;
    }

    if (minConf > 0 && rng.nextPermille() < 180) {
      bestC = trapSize + rng.nextInt(C - trapSize);
    }

    if (bestC !== assign[v]) {
      assign[v] = bestC;
      for (let j = 0; j < nbrs.length; j++) {
        const { ei, isU, peer } = nbrs[j];
        const cu = isU ? bestC : assign[peer];
        const cv = isU ? assign[peer] : bestC;
        const bad = forbidMat[ei * C * C + cu * C + cv];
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

  const t1 = process.hrtime.bigint();
  const wallNs = Number(t1 - t0);
  const totalOps = steps + evals + propagations;
  return {
    solved: totalViol === 0,
    steps,
    evals,
    propagations,
    integerOps,
    floatOps: 0,
    wallMs: wallNs / 1e6,
    nsPerOp: totalOps > 0 ? wallNs / totalOps : 0
  };
}

// --- GoldenProcessRunner Closed-Loop Band-Zoom Verification on N=20, C=13 ---
function verifyGoldenProcessRunnerBandZoom(seed = 20261206) {
  const csp = generateFibonacciMultiValuedCSP(20, 13, seed);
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
    for (let cu = csp.trapSize; cu < 13; cu++) {
      for (let cv = csp.trapSize; cv < 13; cv++) {
        if (csp.forbidMat[ei * 169 + cu * 13 + cv]) {
          forbidPairs.push({ a1: u, c1: cu, a2: v, c2: cv });
        }
      }
    }
  }
  const spec = defineGoldenProcess({
    name: 'GoldenBandZoomCSP20x13',
    axes,
    constraints: { unaryPotentials, forbidPairs },
    phases: [
      { name: 'BandExplore', steps: 13, requireConfirmed: false },
      { name: 'BandZoom', steps: 34, requireConfirmed: true }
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
  const t0 = performance.now();
  const runner = new GoldenProcessRunner(spec, { seed });
  const summary = runner.runSync({ batchSize: 8 });
  const wallMs = performance.now() - t0;
  runner.destroy();
  return {
    processName: summary.processName,
    layoutMode: summary.layoutMode,
    trialsSeen: summary.trialsSeen,
    bestScore: summary.bestConfirmed ? summary.bestConfirmed.primaryScore : null,
    bestViolations: summary.bestConfirmed ? summary.bestConfirmed.telemetry.viol : null,
    certVerdict: summary.bestConfirmed ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
    checksum: summary.checksum,
    wallMs: Number(wallMs.toFixed(3))
  };
}

// --- Sub-Band Unsatisfiability Pruning Micro-Benchmark ---
function benchmarkSubBandUnsatPruning() {
  // Embed an UNSAT 3-var/5-var Fibonacci core (band B_2 / B_3) inside N = 34, 55, 89, 120 variables
  const sizes = [34, 55, 89, 120];
  const results = [];
  for (const N of sizes) {
    // Clauses: core contradiction on vars {0, 1, 2} (8 clauses covering all 2^3 assignments) + 4*N satisfiable outer 3-clauses
    const rng = makeRng(9000 + N);
    const clauses = [];
    for (let mask = 0; mask < 8; mask++) {
      clauses.push(new Int32Array([
        (mask & 1) ? 1 : -1,
        (mask & 2) ? 2 : -2,
        (mask & 4) ? 3 : -3
      ]));
    }
    for (let c = 0; c < N * 4; c++) {
      const a = 4 + rng.nextInt(N - 4);
      let b = 4 + rng.nextInt(N - 4);
      while (b === a) b = 4 + rng.nextInt(N - 4);
      let d = 4 + rng.nextInt(N - 4);
      while (d === a || d === b) d = 4 + rng.nextInt(N - 4);
      clauses.push(new Int32Array([a, -b, d]));
    }

    // 1. Standard unbanded DPLL branching in reverse/outer-first index order N-1..0
    let flatCalls = 0;
    const flatAssign = new Int8Array(N).fill(-1);
    const t0Flat = process.hrtime.bigint();
    function dpllFlat(depth) {
      flatCalls++;
      if (flatCalls > 50000) return false;
      for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        let hasTrue = false, hasUnset = false;
        for (let k = 0; k < cl.length; k++) {
          const lit = cl[k];
          const v = Math.abs(lit) - 1;
          const val = flatAssign[v];
          if (val === -1) hasUnset = true;
          else if ((lit > 0 && val === 1) || (lit < 0 && val === 0)) { hasTrue = true; break; }
        }
        if (!hasTrue && !hasUnset) return false;
      }
      if (depth < 0) return true;
      flatAssign[depth] = 0;
      if (dpllFlat(depth - 1)) return true;
      flatAssign[depth] = 1;
      if (dpllFlat(depth - 1)) return true;
      flatAssign[depth] = -1;
      return false;
    }
    const flatRes = dpllFlat(N - 1);
    const flatNs = Number(process.hrtime.bigint() - t0Flat);

    // 2. Golden Quantum Band Sub-Solvability Pruning (B_0={1}, B_1={2}, B_2={3}, ... checked progressively!)
    let bandCalls = 0;
    let bandEvals = 0;
    const bandAssign = new Int8Array(N).fill(-1);
    const bands = buildFibonacciBandBounds(N);
    const t0Band = process.hrtime.bigint();
    let prunedAtBand = -1;
    for (let bi = 0; bi < bands.length; bi++) {
      const limitVar = bands[bi].end;
      // Filter clauses strictly inside sub-band [0 .. limitVar)
      const subClauses = clauses.filter((cl) => {
        for (let k = 0; k < cl.length; k++) {
          if (Math.abs(cl[k]) - 1 >= limitVar) return false;
        }
        return true;
      });
      function solveBand(vIdx) {
        bandCalls++;
        for (let ci = 0; ci < subClauses.length; ci++) {
          const cl = subClauses[ci];
          let hasTrue = false, hasUnset = false;
          for (let k = 0; k < cl.length; k++) {
            const lit = cl[k];
            const v = Math.abs(lit) - 1;
            const val = bandAssign[v];
            bandEvals++;
            if (val === -1) hasUnset = true;
            else if ((lit > 0 && val === 1) || (lit < 0 && val === 0)) { hasTrue = true; break; }
          }
          if (!hasTrue && !hasUnset) return false;
        }
        if (vIdx >= limitVar) return true;
        bandAssign[vIdx] = 0;
        if (solveBand(vIdx + 1)) return true;
        bandAssign[vIdx] = 1;
        if (solveBand(vIdx + 1)) return true;
        bandAssign[vIdx] = -1;
        return false;
      }
      if (!solveBand(0)) {
        prunedAtBand = bi;
        break;
      }
    }
    const bandNs = Number(process.hrtime.bigint() - t0Band);

    results.push({
      N,
      numClauses: clauses.length,
      flatTimedOut: flatCalls > 50000,
      flatRes,
      flatCalls,
      flatMs: Number((flatNs / 1e6).toFixed(3)),
      prunedAtBand,
      prunedShellVars: bands[prunedAtBand]?.end ?? N,
      bandCalls,
      bandEvals,
      bandMs: Number((bandNs / 1e6).toFixed(3))
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Aggregation & Execution
// ---------------------------------------------------------------------------
function summarizeRuns(runs) {
  const n = runs.length;
  let solved = 0;
  let sumOps = 0;
  let sumEvals = 0;
  let sumProps = 0;
  let sumIntOps = 0;
  let sumFloatOps = 0;
  let sumWallMs = 0;
  for (const r of runs) {
    if (r.solved) solved++;
    sumOps += r.flips ?? r.steps;
    sumEvals += r.evals;
    sumProps += r.propagations;
    sumIntOps += r.integerOps;
    sumFloatOps += r.floatOps;
    sumWallMs += r.wallMs;
  }
  const totalWorkOps = sumOps + sumEvals + sumProps;
  const totalNs = sumWallMs * 1e6;
  return {
    solved: `${solved}/${n}`,
    solvedPct: Number(((100 * solved) / n).toFixed(1)),
    avgSteps: Number((sumOps / n).toFixed(1)),
    avgEvals: Number((sumEvals / n).toFixed(1)),
    avgProps: Number((sumProps / n).toFixed(1)),
    avgIntOps: Number((sumIntOps / n).toFixed(1)),
    avgFloatOps: Number((sumFloatOps / n).toFixed(1)),
    avgWallMs: Number((sumWallMs / n).toFixed(3)),
    nsPerStep: Number((totalNs / Math.max(1, sumOps)).toFixed(1)),
    nsPerEval: Number((totalNs / Math.max(1, totalWorkOps)).toFixed(1))
  };
}

function main() {
  console.log('=== STAGE-0 R&D EXTENSION STUDY 2: GOLDEN SATISFIABILITY PROBE ===\n');

  // 1. Numerak Substrate
  const substrate = auditNumerakSubstrate();
  console.log('[Pillar 1] Numerak Substrate Audit:', JSON.stringify(substrate, null, 2));

  // 2. Pure Golden Boolean Logic (B_phi)
  const boolLogic = verifyGoldenBooleanLogic();
  console.log('\n[Pillar 2] Pure Golden Boolean Logic (B_phi):', JSON.stringify(boolLogic, null, 2));

  // Warmup V8 JIT before timed benchmarks
  {
    const warmSat = generateStructuredAsymmetricKSAT(34, 999);
    const warmAdj = buildSatAdjacency(warmSat);
    for (let i = 0; i < 4; i++) {
      solveSatBaseline(warmSat, warmAdj, { seed: i + 1, maxFlips: 500 });
      solveSatFloatExpGoldenBand(warmSat, warmAdj, { seed: i + 1, maxFlips: 500 });
      solveSatPureGloat252(warmSat, warmAdj, { seed: i + 1, maxFlips: 500 });
      solveSatQcspBandZoom(warmSat, warmAdj, { seed: i + 1, maxFlips: 500 });
    }
    const warmCsp = generateFibonacciMultiValuedCSP(20, 13, 999);
    for (let i = 0; i < 4; i++) {
      solveCspBaseline(warmCsp, { seed: i + 1, maxSteps: 500 });
      solveCspFloatExpGoldenBand(warmCsp, { seed: i + 1, maxSteps: 500 });
      solveCspPureGloat252(warmCsp, { seed: i + 1, maxSteps: 500 });
      solveCspQcspBandZoom(warmCsp, { seed: i + 1, maxSteps: 500 });
    }
  }

  // 3A. Structured Asymmetric k-SAT across N = 20, 34, 55, 89, 120
  const satNs = [20, 34, 55, 89, 120];
  const satTrials = 8;
  const satResults = [];
  for (const N of satNs) {
    const v1Runs = [], v2Runs = [], v3Runs = [], v4Runs = [];
    const maxFlips = N * 120;
    for (let t = 0; t < satTrials; t++) {
      const inst = generateStructuredAsymmetricKSAT(N, 202600 + N * 17 + t);
      const adj = buildSatAdjacency(inst);
      v1Runs.push(solveSatBaseline(inst, adj, { seed: 1000 + t, maxFlips }));
      v2Runs.push(solveSatFloatExpGoldenBand(inst, adj, { seed: 2000 + t, maxFlips }));
      v3Runs.push(solveSatPureGloat252(inst, adj, { seed: 3000 + t, maxFlips }));
      v4Runs.push(solveSatQcspBandZoom(inst, adj, { seed: 4000 + t, maxFlips }));
    }
    satResults.push({
      N,
      clauses: Math.round(N * 3.85) + Math.round(N * 0.45),
      V1_Baseline: summarizeRuns(v1Runs),
      V2_FloatExp_Band: summarizeRuns(v2Runs),
      V3_PureGloat252_Band: summarizeRuns(v3Runs),
      V4_QCSP_BandZoom: summarizeRuns(v4Runs)
    });
  }
  console.log('\n[Pillar 3A] Structured Asymmetric k-SAT (N=20..120):', JSON.stringify(satResults, null, 2));

  // 3B. Multi-Valued Fibonacci CSPs:
  // Sweep 1: N = 20, 34, 55, 89, 120 at C = 13
  // Sweep 2: C = 8, 13, 21, 34 at N = 34
  const cspGrid = [
    { N: 20, C: 13 },
    { N: 34, C: 13 },
    { N: 55, C: 13 },
    { N: 89, C: 13 },
    { N: 120, C: 13 },
    { N: 34, C: 8 },
    { N: 34, C: 21 },
    { N: 34, C: 34 }
  ];
  const cspTrials = 8;
  const cspResults = [];
  for (const { N, C } of cspGrid) {
    const v1Runs = [], v2Runs = [], v3Runs = [], v4Runs = [];
    const maxSteps = N * C * 8;
    for (let t = 0; t < cspTrials; t++) {
      const csp = generateFibonacciMultiValuedCSP(N, C, 505000 + N * 101 + C * 13 + t);
      v1Runs.push(solveCspBaseline(csp, { seed: 1100 + t, maxSteps }));
      v2Runs.push(solveCspFloatExpGoldenBand(csp, { seed: 2100 + t, maxSteps }));
      v3Runs.push(solveCspPureGloat252(csp, { seed: 3100 + t, maxSteps }));
      v4Runs.push(solveCspQcspBandZoom(csp, { seed: 4100 + t, maxSteps }));
    }
    cspResults.push({
      N,
      C,
      edges: Math.round(N * 3.5),
      V1_Baseline: summarizeRuns(v1Runs),
      V2_FloatExp_Band: summarizeRuns(v2Runs),
      V3_PureGloat252_Band: summarizeRuns(v3Runs),
      V4_QCSP_BandZoom: summarizeRuns(v4Runs)
    });
  }
  console.log('\n[Pillar 3B] Multi-Valued Fibonacci CSPs (N=20..120, C=8,13,21,34):', JSON.stringify(cspResults, null, 2));

  // 3C. GoldenProcessRunner Closed-Loop Verification
  const runnerSummary = verifyGoldenProcessRunnerBandZoom();
  console.log('\n[Pillar 3C] GoldenProcessRunner Closed-Loop Band-Zoom:', JSON.stringify(runnerSummary, null, 2));

  // 3D. Sub-Band Unsatisfiability Pruning Micro-Benchmark
  const unsatPruning = benchmarkSubBandUnsatPruning();
  console.log('\n[Pillar 3D] Golden Quantum Band Sub-Solvability Pruning (UNSAT Core):', JSON.stringify(unsatPruning, null, 2));
}

main();
