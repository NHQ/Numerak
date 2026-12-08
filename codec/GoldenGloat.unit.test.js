import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PHI,
  CONSTANT_C,
  GLOAT_GLOG_SUB,
  GLOAT_FIB_SUB,
  GOLDEN_DISCRIMINANT_SHIFT,
  BASE_GLOG_RESONANCES,
  GLOAT4_REGULAR,
  GLOAT8_REGULAR,
  GLOAT8_UNIFORM,
  GLOAT8_SUPER,
  GLOAT16_REGULAR,
  GLOAT16_UNIFORM,
  GLOAT16_SUPER,
  GLOAT32_REGULAR,
  GLOAT32_SUPER,
  createGloatConfig,
  gloatZero,
  gloatNaR,
  gloatOne,
  gloatToSigned,
  gloatIsZero,
  gloatIsNaR,
  gloatNeg,
  gloatCmp,
  gloatRecip,
  encodeGloat,
  decodeGloat,
  encodeGGloatTower,
  decodeGGloatTower,
  goldenGaussianPhiPlus,
  goldenGaussianPhiMinus,
  gloatMul,
  gloatDiv,
  gloatSqrt,
  gloatRsqrt,
  gloatAdd,
  gloatSub,
  DirtyGloatAccumulator,
  gloatDot,
  gloatDecodeMatmul,
  gloatEncodeMatmul,
  gloatMatMul,
  evalAnchorRelative,
  invertAnchorRelative,
  encodeBaseQuantumBand,
  decodeBaseQuantumBand,
  projectHighBits,
  projectLowBitsAndPrimes,
  recoverRationalFromFibPrimes,
  projectAllBitsTower,
  createUGloatConfig,
  UGLOAT4_POS,
  UGLOAT8_POS,
  UGLOAT8_REGULAR,
  UGLOAT8_SUPER,
  UGLOAT16_POS,
  UGLOAT16_REGULAR,
  UGLOAT16_SUPER,
  searchReciprocalDiophantineRoots,
  gloatHarmonicBigIntRangeSum,
  gloatAstrolargeTowerHarmonicSum,
  harmonizeWeightSpectrum,
  evalHarmonicSpectrum,
  HarmonicParameterBank,
  astrolargeFloorHarmonicAdd,
  encodeUGloat,
  decodeUGloat,
  ugloatRecip,
  ugloatSwarRecipU32,
  ugloatMul,
  ugloatRsqrt,
  ugloatAdd,
  encodeUProb8,
  decodeUProb8,
  uprob8Mul,
  uprob8SurprisalGLog,
  gloatPowInt,
  gloatCbrt,
  gloatGeoMean,
  gloatOctaveMod,
  gloatSuperIntMod,
  gloatFmod,
  gloatHarmonicRangeSum,
  gloatSumReciprocals,
  partialHarmonicQuantizer,
  findBaseBridgeConvergents,
  GoldenGloatProcess,
  NumerakMathAPI,
  NumerakGraph,
  Numerak,
  getOrInitRuntime
} from '../numerak.js';
import { NumerakEngineV2 } from '../engine_v2.js';
import { GLOAT16_UNIFORM_252, WGSL_GOLDEN_GLOAT } from './GoldenGloat.js';
import { CASSINI_ROTOR_MODULI, CASSINI_ROTOR_R_LCM_PERIOD } from '../deep_learning/GoldenPisanoTransformerSSM.js';
import { QCSP_BIAS_CLAMP_FIB10 } from '../deep_learning/GoldenQCSPSolver.js';
import { CASSINI_MODULI } from '../deep_learning/BotanicalProcessSpecs.js';

describe('Suite 1 — Fundamental Gloat (`iEEEEE`) Standalone Analytical Unit Tests', () => {
  it('enforces complete W-bit bijection, zero -0, single NaR, and 1-cycle signed two\'s-complement ordering across gloat4/8/16', () => {
    for (const cfg of [GLOAT4_REGULAR, GLOAT8_REGULAR, GLOAT8_UNIFORM, GLOAT8_SUPER, GLOAT16_REGULAR]) {
      const totalStates = 1 << cfg.width;
      assert.equal(gloatIsZero(0, cfg), true);
      assert.equal(decodeGloat(0, cfg), 0);
      assert.equal(Object.is(decodeGloat(0, cfg), -0), false);
      assert.equal(gloatNeg(0, cfg), 0, 'neg(0) must be 0 (no redundant -0)');

      const nar = gloatNaR(cfg);
      assert.equal(nar, cfg.half);
      assert.equal(gloatIsNaR(nar, cfg), true);
      assert.equal(Number.isNaN(decodeGloat(nar, cfg)), true);
      assert.equal(gloatNeg(nar, cfg), nar, 'neg(NaR) must stay NaR');

      const one = gloatOne(cfg);
      assert.equal(decodeGloat(one, cfg), 1.0);
      assert.equal(decodeGloat(gloatNeg(one, cfg), cfg), -1.0);

      // Collect all 2^W - 1 finite states ordered by hardware signed two's-complement integer!
      const finiteSigned = [];
      for (let u = 0; u < totalStates; u++) {
        if (u === nar) continue;
        finiteSigned.push({ u, s: gloatToSigned(u, cfg), val: decodeGloat(u, cfg) });
      }
      assert.equal(finiteSigned.length, totalStates - 1);
      finiteSigned.sort((a, b) => a.s - b.s);

      for (let i = 1; i < finiteSigned.length; i++) {
        assert.ok(
          finiteSigned[i].val > finiteSigned[i - 1].val,
          `Strict hardware signed monotonicity violated at width=${cfg.width} mode=${cfg.mode}: s=${finiteSigned[i - 1].s} (${finiteSigned[i - 1].val}) vs s=${finiteSigned[i].s} (${finiteSigned[i].val})`
        );
        assert.equal(gloatCmp(finiteSigned[i - 1].u, finiteSigned[i].u, cfg), -1);
        assert.equal(gloatCmp(finiteSigned[i].u, finiteSigned[i - 1].u, cfg), 1);
      }
    }
  });

  it('achieves 100% lossless 1-op modular reciprocal (half - u) & mask across ALL non-zero finite states and 0 <-> NaR', () => {
    for (const cfg of [GLOAT4_REGULAR, GLOAT8_REGULAR, GLOAT8_SUPER, GLOAT16_REGULAR, GLOAT16_SUPER, GLOAT16_UNIFORM]) {
      const totalStates = 1 << cfg.width;
      assert.equal(gloatRecip(gloatZero(), cfg), gloatNaR(cfg));
      assert.equal(gloatRecip(gloatNaR(cfg), cfg), gloatZero());

      let checked = 0;
      for (let u = 1; u < totalStates; u++) {
        if (u === cfg.half) continue;
        const invU = gloatRecip(u, cfg);
        assert.equal(gloatRecip(invU, cfg), u, 'Involution recip(recip(u)) === u');
        const prod = decodeGloat(u, cfg) * decodeGloat(invU, cfg);
        assert.ok(Math.abs(prod - 1.0) < 1e-12, `Expected exact 1.0 product, got ${prod} at u=${u}`);
        checked += 1;
      }
      assert.equal(checked, totalStates - 2);
    }
  });

  it('verifies regular seamless quantx sub-bands, super_octave exact consecutive integers + unit fractions, and recursive ggloat landmarks', () => {
    // 1. Regular mode: exact Golden powers phi^e at m = 0 and seamless monotonic rungs inside [phi^e, phi^(e+1))
    for (let e = -8; e <= 8; e++) {
      const target = Math.pow(PHI, e);
      const code = encodeGloat(target, GLOAT16_REGULAR);
      assert.ok(Math.abs(decodeGloat(code, GLOAT16_REGULAR) - target) / target < 1e-14);
    }

    // 2. Super-octave mode: exact consecutive integers 0..+-32 (gloat8), 0..+-8192 (gloat16), and exact +-536,870,912 (gloat32)
    for (let n = -32; n <= 32; n++) {
      assert.equal(decodeGloat(encodeGloat(n, GLOAT8_SUPER), GLOAT8_SUPER), n);
    }
    for (const n of [-8192, -4096, -1597, -377, -100, -17, -1, 0, 1, 7, 42, 252, 1024, 8191, 8192]) {
      assert.equal(decodeGloat(encodeGloat(n, GLOAT16_SUPER), GLOAT16_SUPER), n);
    }
    for (const n of [-536870912, -123456789, -16777217, 16777217, 100000000, 536870912]) {
      assert.equal(decodeGloat(encodeGloat(n, GLOAT32_SUPER), GLOAT32_SUPER), n);
    }

    // Exact unit fractions +-1/k in super_octave mode (including non-dyadic 1/3, 1/5, 1/7, 1/10, 1/12, 1/377, 1/8192)
    for (const denom of [2, 3, 5, 6, 7, 9, 10, 11, 12, 15, 60, 100, 252, 377, 8192]) {
      const posCode = encodeGloat(1 / denom, GLOAT16_SUPER);
      const negCode = encodeGloat(-1 / denom, GLOAT16_SUPER);
      assert.ok(Math.abs(decodeGloat(posCode, GLOAT16_SUPER) * denom - 1.0) < 1e-15, `1/${denom} exact`);
      assert.ok(Math.abs(decodeGloat(negCode, GLOAT16_SUPER) * denom + 1.0) < 1e-15, `-1/${denom} exact`);
      assert.equal(decodeGloat(gloatRecip(posCode, GLOAT16_SUPER), GLOAT16_SUPER), denom);
    }

    // 3. Optional recursive G-Tower `ggloat` mode for astrolarge landmarks B_r = L_{2^r}
    const b10 = projectAllBitsTower(10); // L_1024 (~214 digits)
    const ggCode = encodeGGloatTower(b10, { width: 16, towerBits: 5 });
    const ggDec = decodeGGloatTower(ggCode, { width: 16, towerBits: 5 });
    assert.equal(ggDec.r, 10);
    assert.equal(ggDec.m, 0);
    assert.equal(ggDec.exactLandmarkBigInt, b10);
  });

  it('verifies anchor-relative 10.5 -> 15 identity, arbitrary-base quantum bands (b = 2, 10, 12, 16), and 252/377 gLog resonances', () => {
    assert.equal(evalAnchorRelative(10, 0.5), 15);
    const inv15 = invertAnchorRelative(15, 10);
    assert.equal(inv15.q, 0.5);
    assert.equal(inv15.combined, 10.5);

    assert.equal(GLOAT_GLOG_SUB, 252);
    assert.equal(GLOAT_FIB_SUB, 377);
    assert.ok(Math.abs(BASE_GLOG_RESONANCES[2].approx - BASE_GLOG_RESONANCES[2].exact) / BASE_GLOG_RESONANCES[2].exact < 4e-5);
    assert.ok(Math.abs(BASE_GLOG_RESONANCES[10].approx - BASE_GLOG_RESONANCES[10].exact) / BASE_GLOG_RESONANCES[10].exact < 4e-5);

    // Exact integer roundtrip across [b + 1 .. b^2] for bases 2, 10, 12, 16
    for (const base of [2, 10, 12, 16]) {
      for (let n = base + 1; n <= base * base; n++) {
        const band = encodeBaseQuantumBand(n, base);
        const rec = decodeBaseQuantumBand(band);
        assert.ok(Math.abs(rec - n) < 1e-12, `Base ${base} integer ${n} roundtrip failed: got ${rec}`);
        const negBand = encodeBaseQuantumBand(-n, base);
        assert.ok(Math.abs(decodeBaseQuantumBand(negBand) + n) < 1e-12);
      }
    }
  });

  it('enforces all 6 exact Golden Gaussian Logarithm fixed points and pure-integer Gloat ALU + MatMul accuracy', () => {
    // 6 Exact Algebraic Fixed Points of Phi_+(Delta) and Phi_-(Delta)
    assert.equal(goldenGaussianPhiPlus(1), 1);                                                          // 1. Phi_+(1) = +1
    assert.equal(goldenGaussianPhiMinus(1), -2);                                                        // 2. Phi_-(1) = -2
    assert.equal(goldenGaussianPhiMinus(2), -1);                                                        // 3. Phi_-(2) = -1
    assert.ok(Math.abs(goldenGaussianPhiPlus(0) - (1 + goldenGaussianPhiPlus(3))) < 1e-15);             // 4. Phi_+(0) = 1 + Phi_+(3)
    assert.ok(Math.abs(goldenGaussianPhiPlus(2) - GOLDEN_DISCRIMINANT_SHIFT) < 1e-15);                  // 5. Phi_+(2) = 1 - C = delta
    assert.ok(Math.abs(goldenGaussianPhiMinus(4) - (-CONSTANT_C)) < 1e-15);                             // 6. Phi_-(4) = -C

    // Pure-integer ALU checks on gloat16
    const pairs = [[3.5, 2.25], [-4.2, 1.75], [0.125, 16.0], [PHI * PHI, PHI], [-7.5, -0.5]];
    for (const [x, y] of pairs) {
      const ga = encodeGloat(x, GLOAT16_REGULAR);
      const gb = encodeGloat(y, GLOAT16_REGULAR);

      const mulVal = decodeGloat(gloatMul(ga, gb, GLOAT16_REGULAR), GLOAT16_REGULAR);
      assert.ok(Math.abs(mulVal - x * y) / Math.abs(x * y) < 0.005, `mul(${x}, ${y}) -> ${mulVal}`);

      const divVal = decodeGloat(gloatDiv(ga, gb, GLOAT16_REGULAR), GLOAT16_REGULAR);
      assert.ok(Math.abs(divVal - x / y) / Math.abs(x / y) < 0.005, `div(${x}, ${y}) -> ${divVal}`);

      const addVal = decodeGloat(gloatAdd(ga, gb, GLOAT16_REGULAR), GLOAT16_REGULAR);
      assert.ok(Math.abs(addVal - (x + y)) / Math.max(1e-6, Math.abs(x + y)) < 0.006, `add(${x}, ${y}) -> ${addVal}`);

      const subVal = decodeGloat(gloatSub(ga, gb, GLOAT16_REGULAR), GLOAT16_REGULAR);
      assert.ok(Math.abs(subVal - (x - y)) / Math.max(1e-6, Math.abs(x - y)) < 0.006, `sub(${x}, ${y}) -> ${subVal}`);
    }

    // Exact cancellation a + (-a) === 0
    const gPi = encodeGloat(Math.PI, GLOAT16_REGULAR);
    assert.equal(gloatAdd(gPi, gloatNeg(gPi, GLOAT16_REGULAR), GLOAT16_REGULAR), 0);
    assert.equal(gloatSub(gPi, gPi, GLOAT16_REGULAR), 0);

    // Pure-shift sqrt and rsqrt
    for (const v of [0.0625, 0.25, 1.0, PHI * PHI, 9.0, 144.0]) {
      const gv = encodeGloat(v, GLOAT16_REGULAR);
      const sq = decodeGloat(gloatSqrt(gv, GLOAT16_REGULAR), GLOAT16_REGULAR);
      const rsq = decodeGloat(gloatRsqrt(gv, GLOAT16_REGULAR), GLOAT16_REGULAR);
      assert.ok(Math.abs(sq - Math.sqrt(v)) / Math.sqrt(v) < 0.004);
      assert.ok(Math.abs(rsq - 1 / Math.sqrt(v)) / (1 / Math.sqrt(v)) < 0.004);
    }

    // Matmul-assisted batch de/encoding & 2x2 matrix multiplication
    const rawMatA = new Float64Array([1.5, -2.0, 0.5, 3.0]);
    const rawMatB = new Float64Array([2.0, 1.0, -1.5, 4.0]);
    const encA = gloatEncodeMatmul(rawMatA, GLOAT16_REGULAR);
    const encB = gloatEncodeMatmul(rawMatB, GLOAT16_REGULAR);
    const mm = gloatMatMul(encA, encB, 2, 2, 2, GLOAT16_REGULAR, { exactDirty: true });
    const expected = [6.0, -6.5, -3.5, 12.5];
    for (let i = 0; i < 4; i++) {
      assert.ok(Math.abs(mm.values[i] - expected[i]) < 0.05, `Expected ${expected[i]}, got ${mm.values[i]}`);
    }
  });

  it('eliminates catastrophic cancellation in DirtyGloatAccumulator ((+B_30) + 5 + 3 + (-B_30) === 8)', () => {
    const acc = new DirtyGloatAccumulator();
    acc.addTowerLandmark(30, 1n);   // +L_{2^30} (~10^223,975,258)
    acc.addScalar(5);
    acc.addScalar(3);
    acc.addTowerLandmark(30, -1n);  // -L_{2^30}
    assert.ok(Math.abs(acc.toNumber() - 8.0) < 1e-9);

    // Dense Golden-octave cancellation: +1e12 + 5 + 3 - 1e12 === 8
    acc.reset();
    const gBig = encodeGloat(1e12, GLOAT32_REGULAR);
    const gNegBig = gloatNeg(gBig, GLOAT32_REGULAR);
    const g5 = encodeGloat(5, GLOAT32_REGULAR);
    const g3 = encodeGloat(3, GLOAT32_REGULAR);
    acc.addGloat(gBig, GLOAT32_REGULAR)
       .addGloat(g5, GLOAT32_REGULAR)
       .addGloat(g3, GLOAT32_REGULAR)
       .addGloat(gNegBig, GLOAT32_REGULAR);
    assert.ok(Math.abs(acc.toNumber() - 8.0) < 1e-4);

    const dotRes = gloatDot([gBig, g5, g3, gNegBig], [gloatOne(GLOAT32_REGULAR), gloatOne(GLOAT32_REGULAR), gloatOne(GLOAT32_REGULAR), gloatOne(GLOAT32_REGULAR)], GLOAT32_REGULAR);
    assert.ok(Math.abs(dotRes.value - 8.0) < 1e-4);
  });

  it('verifies all Three-Projection Decoders (High-Bit Scientific, Low-Bit 2^64 + 160B Fib-Prime LUT + Farey Lock, Full BigInt)', () => {
    // Cross-check Views 1, 2, and 3 across r = 1..14
    for (let r = 1; r <= 14; r++) {
      const full = projectAllBitsTower(r);
      const hi = projectHighBits(r);
      const lo = projectLowBitsAndPrimes(r);

      const actualBitLen = BigInt(full.toString(2).length - 1);
      assert.equal(hi.exp2, actualBitLen, `exp2 mismatch at r=${r}`);
      assert.equal(lo.low64, full & 0xffffffffffffffffn, `low64 mismatch at r=${r}`);
      assert.equal(lo.twoAdicValPlus1, r + 1, `2-adic valuation ctz64(B_r + 1) === r + 1 failed at r=${r}`);

      for (const p of [89, 233, 1597, 28657, 514229]) {
        assert.equal(BigInt(lo.primeResidues[p]), full % BigInt(p), `O(1) Fib-prime orbit LUT mismatch at r=${r}, p=${p}`);
      }
    }

    // Astrolarge r = 30 (~224 million decimal digits) in O(1) / 30 squarings!
    const hi30 = projectHighBits(30);
    const lo30 = projectLowBitsAndPrimes(30);
    assert.equal(hi30.exp2, 745436578n);
    assert.equal(lo30.low64Hex, '0xfe79a88a7fffffff');
    assert.equal(lo30.twoAdicValPlus1, 31);

    // Exact CRT + Half-GCD Farey Rational Reconstruction over Fibonacci primes
    for (const [num, den] of [[-355n, 113n], [1804n, 377n], [9876543n, 7654321n]]) {
      const residues = {};
      for (const p of [89, 233, 1597, 28657, 514229]) {
        const pBig = BigInt(p);
        // Modular inverse via Fermat p^(p-2) or extended gcd
        let base = ((den % pBig) + pBig) % pBig;
        let exp = pBig - 2n;
        let invDen = 1n;
        while (exp > 0n) {
          if (exp & 1n) invDen = (invDen * base) % pBig;
          base = (base * base) % pBig;
          exp >>= 1n;
        }
        residues[p] = Number((((num % pBig) + pBig) % pBig * invDen) % pBig);
      }
      const locked = recoverRationalFromFibPrimes(residues);
      assert.equal(locked.num, num);
      assert.equal(locked.den, den);
    }
  });

  it('verifies Unsigned UGloat (~u 1-NOT-gate lossless reciprocal & 4x/8x SWAR), UProb8 surprisal, extended math, modulo, and Harmonic summers', () => {
    // 1. Unsigned UGloat: 100% of all 2^W states are distinct positive reals, and (~u & mask) is 100% lossless reciprocal!
    for (const uCfg of [UGLOAT4_POS, UGLOAT8_POS, UGLOAT16_POS]) {
      const size = 1 << uCfg.width;
      let prev = 0;
      for (let u = 0; u < size; u++) {
        const val = decodeUGloat(u, uCfg);
        assert.ok(val > prev, 'Strict unsigned monotonicity');
        prev = val;
        const invU = ugloatRecip(u, uCfg);
        assert.ok(Math.abs(val * decodeUGloat(invU, uCfg) - 1.0) < 1e-12, `UGloat${uCfg.width} ~u reciprocal exact at u=${u}`);
      }
    }

    // 2. SWAR 4x ugloat8 reciprocal in ONE 32-bit ~packedU32 instruction (zero carry bleed across bytes!)
    const b0 = encodeUGloat(0.25, UGLOAT8_POS);
    const b1 = encodeUGloat(2.0, UGLOAT8_POS);
    const b2 = encodeUGloat(13.0, UGLOAT8_POS);
    const b3 = encodeUGloat(0.05, UGLOAT8_POS);
    const packed = ((b0 & 0xff) | ((b1 & 0xff) << 8) | ((b2 & 0xff) << 16) | ((b3 & 0xff) << 24)) >>> 0;
    const invPacked = ugloatSwarRecipU32(packed);
    assert.equal(invPacked & 0xff, ugloatRecip(b0, UGLOAT8_POS));
    assert.equal((invPacked >>> 8) & 0xff, ugloatRecip(b1, UGLOAT8_POS));
    assert.equal((invPacked >>> 16) & 0xff, ugloatRecip(b2, UGLOAT8_POS));
    assert.equal((invPacked >>> 24) & 0xff, ugloatRecip(b3, UGLOAT8_POS));

    // UGloat mul, rsqrt, and subtraction-free add
    const ua = encodeUGloat(3.5, UGLOAT16_POS);
    const ub = encodeUGloat(2.25, UGLOAT16_POS);
    assert.ok(Math.abs(decodeUGloat(ugloatMul(ua, ub, UGLOAT16_POS), UGLOAT16_POS) - 7.875) / 7.875 < 0.003);
    assert.ok(Math.abs(decodeUGloat(ugloatRsqrt(encodeUGloat(16.0, UGLOAT16_POS), UGLOAT16_POS), UGLOAT16_POS) - 0.25) < 0.002);
    assert.ok(Math.abs(decodeUGloat(ugloatAdd(ua, ub, UGLOAT16_POS), UGLOAT16_POS) - 5.75) / 5.75 < 0.003);

    // 3. UProb8 sub-unit probability byte (0, 1] with zero-op negative log-likelihood
    const p1 = encodeUProb8(1 / PHI);
    const p2 = encodeUProb8(1 / (PHI * PHI));
    assert.ok(Math.abs(decodeUProb8(uprob8Mul(p1, p2)) - Math.pow(PHI, -3)) < 1e-12);
    assert.equal(uprob8SurprisalGLog(p1), 1.0);
    assert.equal(uprob8SurprisalGLog(p2), 2.0);

    // 4. Extended Math: PowInt, Cbrt, GeoMean, OctaveMod, SuperIntMod, Fmod
    const g2 = encodeGloat(2.0, GLOAT16_REGULAR);
    assert.ok(Math.abs(decodeGloat(gloatPowInt(g2, 5, GLOAT16_REGULAR), GLOAT16_REGULAR) - 32.0) / 32.0 < 0.005);
    const gNeg27 = encodeGloat(-27.0, GLOAT16_REGULAR);
    assert.ok(Math.abs(decodeGloat(gloatCbrt(gNeg27, GLOAT16_REGULAR), GLOAT16_REGULAR) + 3.0) < 0.01);
    const gGeo = gloatGeoMean(encodeGloat(1e-8, GLOAT16_REGULAR), encodeGloat(1e8, GLOAT16_REGULAR), GLOAT16_REGULAR);
    assert.ok(Math.abs(decodeGloat(gGeo, GLOAT16_REGULAR) - 1.0) < 0.005);
    assert.equal(gloatOctaveMod(encodeGloat(PHI * PHI, GLOAT16_REGULAR), GLOAT16_REGULAR), 0);

    // Exact integer modulo in super_octave mode
    const s1000 = encodeGloat(1000, GLOAT16_SUPER);
    const s37 = encodeGloat(37, GLOAT16_SUPER);
    assert.equal(decodeGloat(gloatSuperIntMod(s1000, s37, GLOAT16_SUPER), GLOAT16_SUPER), 1000 % 37);
    assert.ok(Math.abs(decodeGloat(gloatFmod(encodeGloat(7.5, GLOAT16_REGULAR), encodeGloat(2.25, GLOAT16_REGULAR), GLOAT16_REGULAR), GLOAT16_REGULAR) - 0.75) < 0.01);

    // Partial-Harmonic Golden Octave Quantizer & O(log Q) Polycycle Convergent Finder (20465 / 9848!)
    const phq = partialHarmonicQuantizer(233, 144); // [234..377] spans ln(377/233) ~ ln(phi)!
    assert.ok(phq.lnPhiError < 1e-3);
    assert.equal(phq.rungs[0], 0);
    assert.equal(phq.rungs[144], 1);
    const convE = findBaseBridgeConvergents('e', { maxDenom: 100000 });
    const hit9848 = convE.convergents.find((c) => c.den === 9848);
    assert.ok(hit9848, 'Must discover 20465 / 9848 super-convergent of 1/ln(phi) in 8 steps');
    assert.equal(hit9848.num, 20465);
    assert.ok(hit9848.ppm < 0.00002, `Expected <0.02 ppb (0.00002 ppm), got ${hit9848.ppm} ppm`);
    assert.ok(hit9848.nextQuotient >= 300, `Super-convergent driven by giant next partial quotient a_9=${hit9848.nextQuotient}`);

    // 5. Fast Harmonic Range Sum & Exact-Denominator Reciprocal Summer
    let exactH1000 = 0;
    for (let m = 1; m <= 1000; m++) exactH1000 += 1 / m;
    assert.ok(Math.abs(gloatHarmonicRangeSum(1, 1000) - exactH1000) < 1e-13);
    // H_{10,000,000} = 16.69531136585985...
    assert.ok(Math.abs(gloatHarmonicRangeSum(1, 10000000) - 16.69531136585985) < 1e-12);

    // Exact LCM(1..16)=720,720 integer folding: 1/2 + 1/3 + 1/6 === 1.0000000000000000 + exact cancellation +1/377 - 1/377!
    const recipCodes = [
      encodeGloat(1 / 2, GLOAT16_SUPER),
      encodeGloat(1 / 3, GLOAT16_SUPER),
      encodeGloat(1 / 6, GLOAT16_SUPER),
      encodeGloat(1 / 377, GLOAT16_SUPER),
      encodeGloat(1 / 7, GLOAT16_SUPER),
      encodeGloat(-1 / 377, GLOAT16_SUPER),
      encodeGloat(-1 / 7, GLOAT16_SUPER)
    ];
    assert.equal(gloatSumReciprocals(recipCodes, GLOAT16_SUPER), 1.0);

    // 6. All Quantization Modes on Unsigned UGloat (Half-Lattice SWAR vs Zero-Inclusive UGloat0)
    const ugSuperHalf = createUGloatConfig({ width: 8, mode: 'super_octave', pBits: 3, zeroInclusive: false });
    for (const n of [2, 3, 5, 7, 10, 64]) {
      const cN = encodeUGloat(n, ugSuperHalf);
      assert.equal(decodeUGloat(cN, ugSuperHalf), n);
      const cInv = ugloatRecip(cN, ugSuperHalf); // 1-NOT-gate (~u)&0xff
      assert.ok(Math.abs(decodeUGloat(cInv, ugSuperHalf) * n - 1.0) < 1e-15);
    }
    assert.equal(decodeUGloat(encodeUGloat(0, UGLOAT16_SUPER), UGLOAT16_SUPER), 0);
    assert.equal(decodeUGloat(encodeUGloat(1, UGLOAT16_SUPER), UGLOAT16_SUPER), 1);
    assert.equal(decodeUGloat(encodeUGloat(16384, UGLOAT16_SUPER), UGLOAT16_SUPER), 16384); // 2x signed Gloat16 exact integer ceiling!
    assert.ok(Math.abs(decodeUGloat(ugloatRecip(encodeUGloat(16384, UGLOAT16_SUPER), UGLOAT16_SUPER), UGLOAT16_SUPER) * 16384 - 1.0) < 1e-15);
    assert.ok(Math.abs(decodeUGloat(encodeUGloat(3.75, UGLOAT8_REGULAR), UGLOAT8_REGULAR) - 3.75) / 3.75 < 0.03);

    // 7. Projective Reciprocal Diophantine Search on P(x) = (x-2)(x-3)(x-4)(x-6)(x-8)
    // P(x) = -1152 + 1584 x - 820 x^2 + 200 x^3 - 23 x^4 + x^5
    const poly23468 = [-1152, 1584, -820, 200, -23, 1];
    const pureGraphRes = searchReciprocalDiophantineRoots(poly23468, { maxAbsInt: 4000, positiveOnly: true, useDivisorSieve: false });
    assert.deepEqual(pureGraphRes.roots, [2, 3, 4, 6, 8]);
    // Vieta reciprocal sum -a_1/a_0 = 1584/1152 = 11/8 = 1.375 === 1/2 + 1/3 + 1/4 + 1/6 + 1/8!
    assert.equal(pureGraphRes.recipSum, 11 / 8);
    assert.equal(pureGraphRes.vietaSmallestRootUpperBound, 3); // Forces smallest root in {1, 2, 3} before any evaluation!
    assert.ok(pureGraphRes.lipschitzSkippedIntegers > 1500, `Expected massive Lipschitz skip-ahead on (0,1], got ${pureGraphRes.lipschitzSkippedIntegers} (evals=${pureGraphRes.graphEvaluations})`);
    assert.equal(pureGraphRes.poleSamples.length, 5);
    assert.ok(pureGraphRes.poleSamples.every((s) => s.isNaRPole));

    // 8. Large-Scale Degree-8 Signed Reciprocal Diophantine Search across [-10,000,000 .. +10,000,000] (20M integer range!)
    // Roots: [-37, -12, 2, 3, 5, 8, 21, 144]
    const roots8 = [-37, -12, 2, 3, 5, 8, 21, 144];
    let poly8 = [1];
    for (const r of roots8) {
      const next = new Array(poly8.length + 1).fill(0);
      for (let i = 0; i < poly8.length; i++) {
        next[i] -= r * poly8[i];
        next[i + 1] += poly8[i];
      }
      poly8 = next;
    }
    const bigDiophRes = searchReciprocalDiophantineRoots(poly8, { maxAbsInt: 10000000, positiveOnly: false, useDivisorSieve: false });
    assert.deepEqual(bigDiophRes.roots, roots8);
    assert.ok(bigDiophRes.graphEvaluations < 650, `Expected <650 reciprocal probes across 20M range, got ${bigDiophRes.graphEvaluations}`);

    // 9. Golden Quantum Harmonizer across 10,000 Continuous Weights + Astrolarge B_100 & 10^5000 Harmonic Spans!
    const sqrt2Spec = harmonizeWeightSpectrum(Math.SQRT2, { baseFibIndex: 12, maxQuanta: 2, domain: 'log' });
    assert.equal(sqrt2Spec.A, 144);
    assert.equal(sqrt2Spec.B, 594);
    assert.equal(sqrt2Spec.E, 2);
    assert.equal(sqrt2Spec.m, 217);
    assert.equal(sqrt2Spec.quanta[0].k, 4429);
    assert.ok(sqrt2Spec.quanta[0].gloat16SuperCode !== null);
    assert.ok(Math.abs(evalHarmonicSpectrum(sqrt2Spec) - Math.SQRT2) < 1e-15);

    // Super-exponential error bound at A = F_12 = 144: K=0 -> 1/(2A)=3.47e-3, K=1 -> 1/(8A^2)=6.03e-6, K=2 -> 1/(128A^4)=1.82e-11, K=3 -> <1e-15!
    let maxErr0Quanta = 0, maxErr1Quantum = 0, maxErr2Quanta = 0, maxErr3Quanta = 0;
    for (let i = 0; i < 10000; i++) {
      const sgn = (i & 1) === 0 ? 1 : -1;
      const w = sgn * (1e-6 + Math.pow(10, -4 + (i / 10000) * 5.2) * (0.5 + 0.5 * Math.abs(Math.sin(i * 1.6180339887))));
      const h0 = harmonizeWeightSpectrum(w, { baseFibIndex: 12, maxQuanta: 0, domain: 'log' });
      const h1 = harmonizeWeightSpectrum(w, { baseFibIndex: 12, maxQuanta: 1, domain: 'log' });
      const h2 = harmonizeWeightSpectrum(w, { baseFibIndex: 12, maxQuanta: 2, domain: 'log' });
      const h3 = harmonizeWeightSpectrum(w, { baseFibIndex: 12, maxQuanta: 3, domain: 'log' });
      maxErr0Quanta = Math.max(maxErr0Quanta, h0.absError);
      maxErr1Quantum = Math.max(maxErr1Quantum, h1.absError);
      maxErr2Quanta = Math.max(maxErr2Quanta, h2.absError / Math.max(1, Math.abs(w)));
      maxErr3Quanta = Math.max(maxErr3Quanta, h3.absError / Math.max(1, Math.abs(w)));
    }
    assert.ok(maxErr0Quanta < 0.004, `Primary Fibonacci harmonic integral max err < 0.004, got ${maxErr0Quanta}`);
    assert.ok(maxErr1Quantum < 1e-5, `+1 harmonic quantum max err < 1e-5, got ${maxErr1Quantum}`);
    assert.ok(maxErr2Quanta < 2e-11, `+2 harmonic quanta matches 1/(128*A^4)=1.82e-11 bound, got ${maxErr2Quanta}`);
    assert.ok(maxErr3Quanta < 1e-14, `+3 harmonic quanta reaches machine precision (<1e-14) across 10,000 weights, got ${maxErr3Quanta}`);

    // Astrolarge harmonic sums: 10^5000 terms (5,000-digit integer!) and Dyadic Lucas Tower B_20 -> B_30 & B_100!
    const h10pow5000 = gloatHarmonicBigIntRangeSum(1n, 10n ** 5000n);
    const expected5000 = 5000 * Math.LN10 + 0.5772156649015329;
    assert.ok(Math.abs(h10pow5000 - expected5000) / expected5000 < 1e-14);
    const tower20to30 = gloatAstrolargeTowerHarmonicSum(20, 30);
    assert.equal(tower20to30.goldenOctavesBig, (1n << 30n) - (1n << 20n));
    const expected20to30 = (1073741824 - 1048576) * Math.log(PHI);
    assert.ok(Math.abs(tower20to30.valueF64 - expected20to30) < 1e-9);
    const tower0to100 = gloatAstrolargeTowerHarmonicSum(0, 100);
    assert.ok(tower0to100.valueF64 > 6e29, `Expected H_{B_100} > 6e29, got ${tower0to100.valueF64}`);
    const tower0to2000 = gloatAstrolargeTowerHarmonicSum(0, 2000);
    assert.ok(tower0to2000.scientific.includes('e+601'), `Expected H_{B_2000} ~ 10^601, got ${tower0to2000.scientific}`);

    // 10. HarmonicParameterBank Live Sub-Tick Momentum & Astrolarge Floor Tangent Linearization
    const bank = new HarmonicParameterBank(2, { baseFibIndex: 12, useSubTickQuantum: true, maxQuantumDenom: 8192 });
    bank.setWeight(0, 0.5);
    // Apply 20 tiny gradient updates (0.0004 each = 0.008 total, each 9x smaller than 1/145 = 0.0069!)
    for (let step = 0; step < 20; step++) bank.applyGradientStep([-0.0004, 0.0004], 1.0);
    assert.ok(Math.abs(bank.getWeight(0) - 0.508) < 2e-4, `Expected sub-tick harmonic accumulation ~0.508, got ${bank.getWeight(0)}`);
    assert.ok(Math.abs(bank.getWeight(1) + 0.008) < 2e-4, `Expected negative sub-tick harmonic accumulation ~-0.008, got ${bank.getWeight(1)}`);
    const astroAdd = astrolargeFloorHarmonicAdd(30, 5000, 3000);
    assert.equal(astroAdd.hopSum, 8000n);
    assert.ok(astroAdd.log10CurvatureErr < -448000000, `Expected < 10^-448M curvature error at B_30 floor, got 10^${astroAdd.log10CurvatureErr}`);
  });

  it('verifies NumerakMathAPI gloat* methods and live WebGPU GoldenGloatProcess parity', async () => {
    const runtime = await getOrInitRuntime(null, { platform: 'node' });
    const api = new NumerakMathAPI(runtime, { limbCount: 8, fpBits: 128 });

    const cfgSuper = api.gloatConfig({ width: 16, mode: 'super_octave' });
    const g7 = api.gloatEncode(7, cfgSuper);
    const gInv7 = api.gloatRecip(g7, cfgSuper);
    assert.ok(Math.abs(api.gloatDecode(gInv7, cfgSuper) * 7 - 1.0) < 1e-15);
    assert.equal(api.gloatAnchorRelative(10, 0.5), 15);
    assert.equal(api.gloatGaussianPhiPlus(1), 1);
    assert.equal(api.gloatGaussianPhiMinus(1), -2);

    // Batch WebGPU execution parity on uniform_glog & regular gloat16 + View-2 Fibonacci primes
    const vecA = new Uint32Array([
      encodeGloat(1.0, GLOAT16_UNIFORM),
      encodeGloat(PHI, GLOAT16_UNIFORM),
      encodeGloat(-2.5, GLOAT16_UNIFORM),
      encodeGloat(0.25, GLOAT16_UNIFORM),
      encodeGloat(9.0, GLOAT16_UNIFORM),
      encodeGloat(-0.5, GLOAT16_UNIFORM),
      0,
      gloatNaR(GLOAT16_UNIFORM)
    ]);
    const vecB = new Uint32Array([
      encodeGloat(2.0, GLOAT16_UNIFORM),
      encodeGloat(PHI * PHI, GLOAT16_UNIFORM),
      encodeGloat(-4.0, GLOAT16_UNIFORM),
      encodeGloat(8.0, GLOAT16_UNIFORM),
      encodeGloat(3.0, GLOAT16_UNIFORM),
      encodeGloat(2.0, GLOAT16_UNIFORM),
      encodeGloat(5.0, GLOAT16_UNIFORM),
      encodeGloat(1.0, GLOAT16_UNIFORM)
    ]);

    for (const op of ['RECIP', 'NEG', 'CMP', 'MUL', 'DIV', 'SQRT', 'RSQRT']) {
      const gpuRes = await api.gloatExec(vecA, vecB, { op, config: GLOAT16_UNIFORM });
      const cpuRes = await GoldenGloatProcess.execute(vecA, vecB, { op, config: GLOAT16_UNIFORM, engine: null });
      if (runtime && runtime.device) {
        assert.equal(gpuRes.backend, 'webgpu');
      }
      assert.deepEqual(Array.from(gpuRes.output), Array.from(cpuRes.output), `GPU/CPU parity mismatch on op=${op}`);
    }

    // Regular ADD & View-2 prime tower parity
    const addA = new Uint32Array([encodeGloat(PHI, GLOAT16_REGULAR), encodeGloat(5.0, GLOAT16_REGULAR), encodeGloat(-3.0, GLOAT16_REGULAR), encodeGloat(1.25, GLOAT16_REGULAR)]);
    const addB = new Uint32Array([encodeGloat(1.0, GLOAT16_REGULAR), encodeGloat(3.0, GLOAT16_REGULAR), encodeGloat(3.0, GLOAT16_REGULAR), encodeGloat(2.75, GLOAT16_REGULAR)]);
    const gpuAdd = await api.gloatExec(addA, addB, { op: 'ADD', config: GLOAT16_REGULAR });
    for (let i = 0; i < addA.length; i++) {
      const dVal = decodeGloat(gpuAdd.output[i], GLOAT16_REGULAR);
      const expVal = decodeGloat(addA[i], GLOAT16_REGULAR) + decodeGloat(addB[i], GLOAT16_REGULAR);
      assert.ok(Math.abs(dVal - expVal) <= 0.02 * Math.max(1, Math.abs(expVal)), `GPU ADD mismatch at ${i}: got ${dVal}, expected ${expVal}`);
    }

    const rLevels = new Uint32Array([0, 1, 2, 5, 10, 20, 30, 40]);
    const gpuPrimes = await api.gloatExec(rLevels, null, { op: 'VIEW2_PRIMES', config: GLOAT16_REGULAR });
    const cpuPrimes = await GoldenGloatProcess.execute(rLevels, null, { op: 'VIEW2_PRIMES', config: GLOAT16_REGULAR, engine: null });
    assert.deepEqual(Array.from(gpuPrimes.output), Array.from(cpuPrimes.output));

    // Graph-builder node check
    if (runtime && runtime.device) {
      const g = new NumerakGraph({ limbCount: 8, fpBits: 128 });
      const outRef = g.goldenGloat('in_a', 'in_b', { elemCount: 8, op: 'RECIP', config: GLOAT16_REGULAR });
      const raw = await Numerak.compute(runtime, g, { in_a: vecA, in_b: vecB }, 1, outRef);
      const outArr = Array.isArray(raw) && raw[0] && raw[0].results ? raw[0].results : raw;
      assert.equal(outArr[0], gloatRecip(vecA[0], GLOAT16_REGULAR));
    }
  });

  it('verifies Stage-1 S1-A GLOAT16_UNIFORM_252, pure-integer ugloatRsqrt, WGSL_GOLDEN_GLOAT, canonical Cassini moduli, and F_10=55 clamp', async () => {
    assert.equal(GLOAT16_UNIFORM_252.P, 252);
    assert.equal(GLOAT16_UNIFORM_252.mode, 'uniform_glog');
    assert.equal(GLOAT16_UNIFORM_252.isPow2P, false);
    assert.equal(gloatNaR(GLOAT16_UNIFORM_252), 0x8000);
    assert.equal(gloatNaR(GLOAT16_UNIFORM), 0x8000);

    // Lossless 16-bit bijection and dyadic accuracy on S=252 vs P=256
    const uTwo252 = encodeGloat(2.0, GLOAT16_UNIFORM_252);
    const errTwo252 = Math.abs(decodeGloat(uTwo252, GLOAT16_UNIFORM_252) - 2.0) / 2.0;
    assert.ok(errTwo252 < 1e-4, `Expected S=252 dyadic alignment <100ppm, got ${errTwo252}`);
    assert.equal(gloatMul(uTwo252, encodeGloat(0.5, GLOAT16_UNIFORM_252), GLOAT16_UNIFORM_252), gloatOne(GLOAT16_UNIFORM_252));
    assert.equal(gloatRsqrt(encodeGloat(PHI * PHI, GLOAT16_UNIFORM_252), GLOAT16_UNIFORM_252), gloatRecip(encodeGloat(PHI, GLOAT16_UNIFORM_252), GLOAT16_UNIFORM_252));

    // Pure-integer ugloatRsqrt across all UGLOAT8_POS states
    for (let u = 0; u <= 255; u++) {
      const r = ugloatRsqrt(u, UGLOAT8_POS);
      assert.ok(Number.isInteger(r) && r >= 0 && r <= 255);
      const val = decodeUGloat(u, UGLOAT8_POS);
      const got = decodeUGloat(r, UGLOAT8_POS);
      const expRsqrt = 1 / Math.sqrt(val);
      if (r > 0 && r < 255) {
        assert.ok(Math.abs(got - expRsqrt) / expRsqrt < 0.08, `ugloatRsqrt mismatch at u=${u}`);
      }
    }

    // Positive WGSL_GOLDEN_GLOAT check + live Dawn compilation
    assert.equal(typeof WGSL_GOLDEN_GLOAT, 'string');
    assert.ok(WGSL_GOLDEN_GLOAT.includes('fn gloat16_rsqrt_uniform'));
    const runtime = await getOrInitRuntime().catch(() => null);
    if (runtime && runtime.device) {
      const mod = runtime.device.createShaderModule({
        code: `${WGSL_GOLDEN_GLOAT}\n@compute @workgroup_size(1) fn main() { _ = gloat16_rsqrt_uniform(GLOAT16_ONE); }`
      });
      const info = await mod.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      assert.equal(errs.length, 0, `WGSL_GOLDEN_GLOAT errors: ${JSON.stringify(errs)}`);
    }

    // Canonical identity & F_10 = 55 clamp
    assert.strictEqual(CASSINI_MODULI, CASSINI_ROTOR_MODULI);
    assert.equal(CASSINI_ROTOR_R_LCM_PERIOD, 400400);
    assert.equal(QCSP_BIAS_CLAMP_FIB10, 55);
  });
});

