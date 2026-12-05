import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { initWebGPU, runtime } from '../../runtime_init.js';

import {
  M18,
  RECIP_2584,
  RECIP_2584_HI,
  RECIP_2584_LO,
  symDiv2584,
  symDivMod2584,
  bitrev,
  sequencyToHadamardIndex,
  hadamardToSequencyIndex,
  buildSequencyPermutation,
  generateHadamardRow,
  countSignChanges,
  fwhtNatural,
  fwhtSequency,
  ifwhtSequency,
  makeSequencyMask,
  applySequencyFilterFH16,
  applySequencyFilterGN,
  createSequencyFilterState,
  encodeSequencyOrderK,
  decodeSequencyOrderK,
} from '../../engine/manifold_factory/GoldenSequencyFilter.js';

import {
  ZECK_12_WEIGHTS,
  ZECK_12_COUNT,
  ZECK_12_SUM,
  balancedDivRem,
  euclideanDivRem,
  rezeroBipolarRails,
  readSignedBands,
  reconstructTelescopicSum,
  createCrossoverState,
  stepZeck12Crossover,
  encodeZeck12Mask,
  decodeZeck12Mask,
  verifyGoldenDorfParity,
} from '../../engine/manifold_factory/GoldenOctaveCrossover.js';

import {
  CASSINI_PERIOD,
  CASSINI_MODULI,
  COS_Q16_LEN,
  COS_Q16,
  cassiniResidues,
  advanceCassiniClock,
  lookupCosSinQ16,
  quantizeCoupledCoeffs,
  createResonatorState,
  stepResSS,
  resonatorEnergy,
  applyTopologyAWalshCoupler,
  clampHurwitzCoupler,
  applyTopologyBHurwitzCoupler,
  applyGuardedBiquadOrFir,
  stepLtvLiouvilleWebsterSweep,
} from '../../engine/manifold_factory/GoldenFormantResonator.js';

import {
  VOICE_WORDS,
  VOICE_VEC4_COUNT,
  VOICE_BYTES,
  BIHARMONIC_ETA_NUM,
  TIER1_BASE_F11,
  TIER1_MAX_DEPTH,
  FLAG_LOCK_W2_DORMANT,
  FLAG_TOPOLOGY_B_HURWITZ,
  FLAG_ENABLE_LTV_HORN,
  FLAG_FORCE_FIR_FALLBACK,
  CSP_PRIORITIES,
  FIB_U64,
  encodeGolay24,
  decodeGolay24,
  packTier0Header,
  unpackTier0Header,
  packU64ToVec2,
  unpackVec2ToU64,
  divMod89Vec2,
  encodeTier1TreeAddress,
  decodeTier1TreeAddress,
  encodeZeckendorfU64Bits,
  decodeZeckendorfU64Bits,
  encodePatchWireFrame,
  decodePatchWireFrame,
  inspectReadOnlyEntropyInterop,
  stepBiharmonicReverbBus,
  allocateVoiceBatchBuffer,
  initVoiceStruct,
  stepVoiceBatchCpu,
} from '../../codec/GoldenManifoldPatchWire.js';

function vectorEnergySq(arr) {
  let acc = 0n;
  for (let i = 0; i < arr.length; i++) {
    const v = BigInt(arr[i] | 0);
    acc += v * v;
  }
  return acc;
}

test('Gate L0: Pure-u32 16-bit limb symDiv2584 exact zero-error match over M18 = 2584', () => {
  assert.equal(M18, 2584);
  assert.equal(RECIP_2584, 0xCAE5D860);
  assert.equal(RECIP_2584_HI, 0xCAE5);
  assert.equal(RECIP_2584_LO, 0xD860);

  for (let x = -26000; x <= 26000; x++) {
    const expected = Number(BigInt(x) / 2584n);
    const actual = symDiv2584(x);
    assert.equal(actual, expected, `symDiv2584 mismatch at x=${x}`);
  }

  const boundaryValues = [
    0, 1, -1, 2583, -2583, 2584, -2584, 2585, -2585,
    65535, -65535, 65536, -65536,
    2147482295, -2147482295,
    2147483646, -2147483646,
    2147483647, -2147483647,
    -2147483648,
  ];
  for (const x of boundaryValues) {
    const expected = Number(BigInt(x) / 2584n);
    const actual = symDiv2584(x);
    assert.equal(actual, expected, `symDiv2584 boundary mismatch at x=${x}`);
    const dm = symDivMod2584(x);
    assert.equal(dm.q, expected);
    assert.equal((Math.imul(dm.q, M18) + dm.r) | 0, x | 0);
  }

  let lcg = 0x13579BDF >>> 0;
  for (let i = 0; i < 10000; i++) {
    lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
    const x = lcg | 0;
    const expected = Number(BigInt(x) / 2584n);
    assert.equal(symDiv2584(x), expected, `symDiv2584 LCG mismatch at i=${i}, x=${x}`);
  }
});

test('Gate FRV1: GoldenSequencyFilter bijection, DC conservation, >= 48 dB rejection, Gap G2.2', () => {
  const perm = buildSequencyPermutation(16);
  assert.equal(perm.n, 16);
  assert.equal(perm.m, 4);
  const seenHad = new Set();

  for (let s = 0; s < 16; s++) {
    const r = sequencyToHadamardIndex(s, 4);
    assert.equal(r, bitrev((s ^ (s >>> 1)) >>> 0, 4));
    assert.equal(perm.seqToHad[s], r);
    assert.equal(hadamardToSequencyIndex(r, 4), s);
    assert.equal(perm.hadToSeq[r], s);
    seenHad.add(r);

    const row = generateHadamardRow(r, 16);
    assert.equal(countSignChanges(row), s, `ZC(H_{r(${s})}) must equal ${s}`);
  }
  assert.equal(seenHad.size, 16);

  const probe = Int32Array.from([
    1440, -987, 610, -377, 233, -144, 89, -55,
    34, -21, 13, -8, 5, -3, 2, -1,
  ]);
  const nat = fwhtNatural(probe);
  const seq = fwhtSequency(probe);
  const invScaled = ifwhtSequency(seq);
  assert.equal(nat.length, 16);
  for (let i = 0; i < 16; i++) {
    assert.equal(invScaled[i], probe[i] * 16);
  }

  const idMask = new Int32Array(16).fill(M18);
  for (const orderK of [1, 2, 3, 4]) {
    const recon = applySequencyFilterFH16(
      probe,
      idMask,
      new Int32Array(16),
      new Int32Array(16),
      orderK
    );
    assert.deepEqual(Array.from(recon), Array.from(probe));
  }

  // DC conservation over 64 ticks with fractional mask[0] = 1292 (exact 1/2)
  const dcInput = new Int32Array(16).fill(1001);
  const halfDcMask = new Int32Array(16);
  halfDcMask[0] = 1292;
  const remFwdDc = new Int32Array(16);
  const remInvDc = new Int32Array(16);
  let dcAccum = 0;
  for (let t = 0; t < 64; t++) {
    const out = applySequencyFilterFH16(dcInput, halfDcMask, remFwdDc, remInvDc, 1);
    dcAccum += out[0];
  }
  assert.equal(dcAccum, (64 * 1001) / 2);

  // DC conservation over 64 ticks with golden ratio mask[0] = 610
  const goldenDcMask = new Int32Array(16);
  goldenDcMask[0] = 610;
  const remFwdG = new Int32Array(16);
  const remInvG = new Int32Array(16);
  let goldenAccum = 0;
  for (let t = 0; t < 64; t++) {
    const out = applySequencyFilterFH16(dcInput, goldenDcMask, remFwdG, remInvG, 1);
    goldenAccum += out[0];
  }
  const expectedGoldenFloor = Math.floor((64 * 1001 * 610) / M18);
  assert.ok(
    Math.abs(goldenAccum - expectedGoldenFloor) <= 2,
    `Golden DC accum ${goldenAccum} drifted from ${expectedGoldenFloor}`
  );

  // LP, BP, HP, NOTCH stopband rejection >= 48 dB
  const profiles = [
    { name: 'LP', opts: { cutoff: 4 }, passBin: 1, stopBin: 12 },
    { name: 'HP', opts: { cutoff: 8 }, passBin: 12, stopBin: 1 },
    { name: 'BP', opts: { lowCut: 3, highCut: 7 }, passBin: 5, stopBin: 13 },
    { name: 'NOTCH', opts: { notchBin: 6, halfWidth: 1 }, passBin: 2, stopBin: 6 },
  ];
  for (const p of profiles) {
    const mask = makeSequencyMask(p.name, p.opts, 16);
    const stopRow = generateHadamardRow(sequencyToHadamardIndex(p.stopBin, 4), 16);
    const stopTone = Int32Array.from(stopRow, (v) => v * 1000);
    const stopOut = applySequencyFilterFH16(
      stopTone,
      mask,
      new Int32Array(16),
      new Int32Array(16),
      1
    );
    const inE = Number(vectorEnergySq(stopTone));
    const outE = Number(vectorEnergySq(stopOut));
    const rejectionDb = outE === 0 ? Infinity : 10 * Math.log10(inE / outE);
    assert.ok(rejectionDb >= 48, `${p.name} stopband rejection ${rejectionDb} dB < 48 dB`);

    const passRow = generateHadamardRow(sequencyToHadamardIndex(p.passBin, 4), 16);
    const passTone = Int32Array.from(passRow, (v) => v * 1000);
    const passOut = applySequencyFilterFH16(
      passTone,
      mask,
      new Int32Array(16),
      new Int32Array(16),
      1
    );
    assert.deepEqual(Array.from(passOut), Array.from(passTone));
  }

  // Gap G2.2 order-k encode/decode wrappers
  for (const k of [1, 2, 3, 4]) {
    const encState = createSequencyFilterState(16);
    const decState = createSequencyFilterState(16);
    const enc = encodeSequencyOrderK(probe, k, idMask, encState);
    assert.equal(enc.orderK, k);
    const dec = decodeSequencyOrderK(enc.coeffs, k, idMask, decState);
    assert.deepEqual(Array.from(dec.signal), Array.from(probe));
  }

  // General N = 32 dyadic filter
  const probe32 = new Int32Array(32);
  for (let i = 0; i < 32; i++) probe32[i] = ((i * 73) % 500) - 250;
  const out32 = applySequencyFilterGN(
    probe32,
    new Int32Array(32).fill(M18),
    new Int32Array(32),
    new Int32Array(32),
    1
  );
  assert.deepEqual(Array.from(out32), Array.from(probe32));
});

test('Gate FRV2: GoldenOctaveCrossover Zeck_12 zero-hysteresis, bipolar rails, GoldenDorf parity', () => {
  assert.equal(ZECK_12_COUNT, 12);
  assert.equal(ZECK_12_SUM, 608);
  assert.equal(ZECK_12_WEIGHTS.length, 12);

  for (const denom of [2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233]) {
    let zeroCount = 0;
    const minRem = -(denom >> 1);
    const maxRem = (denom - 1) >> 1;
    const span = Math.max(16, denom * 2);
    for (let acc = -span; acc <= span; acc++) {
      const { q, r } = balancedDivRem(acc, denom);
      assert.equal(q * denom + r, acc);
      assert.ok(r >= minRem && r <= maxRem, `balancedDivRem rem out of range for d=${denom}`);
      if (q === 0) zeroCount++;

      const euc = euclideanDivRem(acc, denom);
      assert.equal(euc.q * denom + euc.r, acc);
      assert.ok(euc.r >= 0 && euc.r < denom);
    }
    assert.equal(zeroCount, denom, `Zero-hysteresis bucket width must equal denom=${denom}`);
  }

  const state = createCrossoverState();
  for (let t = 0; t < 64; t++) {
    const sample = t < 32 ? ((t - 16) * 47) : (t === 32 ? 2048 : (t === 48 ? -2048 : 0));
    const res = stepZeck12Crossover(sample, state.posRails, state.negRails, state.remBufO);
    assert.equal(res.reconstructed, sample, `0 LSB telescopic reconstruction failed at t=${t}`);
    assert.equal(reconstructTelescopicSum(state.posRails, state.negRails), sample);
    const signed = readSignedBands(state.posRails, state.negRails);
    for (let o = 0; o < 12; o++) {
      assert.ok(state.posRails[o] >= 0 && state.negRails[o] >= 0);
      assert.equal(Math.min(state.posRails[o], state.negRails[o]), 0);
      assert.equal(signed[o], res.bands[o]);
    }
  }

  const pRail = Int32Array.from([10, 5, -3, 0, 12, 8, 4, 2, 1, 9, 6, 3]);
  const nRail = Int32Array.from([4, 9, 2, -5, 12, 0, 7, 2, 0, 3, 6, 1]);
  rezeroBipolarRails(pRail, nRail);
  for (let o = 0; o < 12; o++) {
    assert.ok(pRail[o] >= 0 && nRail[o] >= 0);
    assert.equal(Math.min(pRail[o], nRail[o]), 0);
  }

  for (const n of [0, 1, 7, 42, 144, 233, 376, 377, 608]) {
    const p = verifyGoldenDorfParity(n);
    assert.equal(p.n, n);
    assert.equal(p.sum, n);
    const expectCanonical12 = n < 377;
    assert.equal(p.noAdjacentOnes, expectCanonical12);
    assert.equal(p.goldenDorfMatched, true);
    assert.equal(encodeZeck12Mask(n), p.mask);
    assert.equal(decodeZeck12Mask(p.mask), n);
    if (expectCanonical12) {
      assert.equal(p.mask & (p.mask << 1), 0);
    }
  }
});

test('Gate FRV3: GoldenFormantResonator Cassini clock, exhaustive 647 LUT clamp, Lyapunov contraction, dual couplers, guarded biquad/FIR, and 100k LTV sweep', () => {
  assert.equal(CASSINI_PERIOD, 800800);
  assert.deepEqual(Array.from(CASSINI_MODULI), [47, 25, 13, 89, 233]);
  assert.equal(COS_Q16_LEN, 647);
  assert.equal(COS_Q16.length, 647);
  assert.equal(COS_Q16[0], 2584);
  assert.equal(COS_Q16[646], 0);

  const wrapped = advanceCassiniClock(800799, 1);
  assert.equal(wrapped.tick, 0);
  assert.deepEqual(Array.from(wrapped.residues), [0, 0, 0, 0, 0]);
  const stepped = advanceCassiniClock(0, 12345);
  assert.deepEqual(
    Array.from(stepped.residues),
    [12345 % 47, 12345 % 25, 12345 % 13, 12345 % 89, 12345 % 233]
  );
  assert.deepEqual(Array.from(cassiniResidues(12345)), Array.from(stepped.residues));

  // Exhaustive 647-entry x 4-quadrant LUT radial clamp check
  const m18Sq = M18 * M18;
  for (const r of [0, 1, 610, 1292, 2582, 2583]) {
    const r2 = r * r;
    for (let quad = 0; quad < 4; quad++) {
      for (let k = 0; k < 647; k++) {
        const phase = (quad * 646 + k) % M18;
        const trig = lookupCosSinQ16(phase, COS_Q16);
        assert.ok(Math.abs(trig.c0) <= M18 && Math.abs(trig.s0) <= M18);
        const q = quantizeCoupledCoeffs(phase, r, COS_Q16);
        assert.ok(q.clampSteps <= 2, `clampSteps ${q.clampSteps} > 2 at r=${r}, phase=${phase}`);
        const normSq = q.c_q * q.c_q + q.s_q * q.s_q;
        assert.ok(normSq <= r2 && normSq < m18Sq, `normSq=${normSq} exceeded r2=${r2}`);
      }
    }
  }

  // Zero-input Lyapunov energy contraction over 500 steps
  const resState = createResonatorState(317, 2583);
  resState.x_n = 2000;
  resState.y_n = -1500;
  let prevE = resonatorEnergy(resState);
  for (let s = 0; s < 500; s++) {
    stepResSS(resState, 0);
    const curE = resonatorEnergy(resState);
    assert.ok(curE <= prevE, `Lyapunov energy increased at step ${s}: ${curE} > ${prevE}`);
    prevE = curE;
  }

  // Dual couplers passivity
  const v = [1800, -1200, 950, -640];
  const eIn = vectorEnergySq(v);
  const outWalsh = applyTopologyAWalshCoupler(v[0], v[1], v[2], v[3]);
  assert.ok(vectorEnergySq(outWalsh) <= eIn);

  const clampedH = clampHurwitzCoupler(2238, 1293);
  assert.ok(clampedH.clampSteps <= 2);
  assert.ok(clampedH.ruCos * clampedH.ruCos + clampedH.ruSin * clampedH.ruSin <= m18Sq);

  const outHurwitz = applyTopologyBHurwitzCoupler(v[0], v[1], v[2], v[3], 2238, 1292);
  assert.ok(vectorEnergySq(outHurwitz) <= eIn);

  // Guarded 2-zero biquad & deterministic 3-tap input-FIR fallback
  const bqPass = applyGuardedBiquadOrFir(777, 100, -50, 500, 250, -100, M18, 0, 0, 2400, false);
  assert.equal(bqPass.usedFirFallback, false);
  assert.equal(bqPass.guardFlags, 0);
  assert.equal(bqPass.output, 777);

  const firRadZero = applyGuardedBiquadOrFir(777, 100, -50, 900, -300, 150, M18, 0, 0, 0, false);
  assert.equal(firRadZero.usedFirFallback, true);
  assert.equal(firRadZero.guardFlags & 2, 2);
  assert.equal(firRadZero.output, 900);

  const firBibo = applyGuardedBiquadOrFir(777, 100, -50, 600, -200, 100, 6000, -5000, 4000, 2400, false);
  assert.equal(firBibo.usedFirFallback, true);
  assert.equal(firBibo.guardFlags & 1, 1);

  // 100,000-step LTV Liouville-Webster horn-flare sweep
  let alpha = 0;
  for (let s = 0; s < 100000; s++) {
    const dAlpha = (s % 200) < 100 ? 25 : -25;
    const basePhase = (s * 3) % M18;
    const sw = stepLtvLiouvilleWebsterSweep(alpha, dAlpha, basePhase, 2583, COS_Q16);
    assert.ok(sw.alpha >= 0 && sw.alpha <= 2583);
    assert.ok(sw.clampSteps <= 2);
    const normSq = sw.c_q * sw.c_q + sw.s_q * sw.s_q;
    assert.ok(normSq < m18Sq, `LTV sweep exceeded M18^2 at s=${s}`);
    alpha = sw.alpha;
  }
});

test('Gate FRV4: GoldenManifoldPatchWire Golay-24, Tier-1 d=9 >2^53, Tier-2 frame, biharmonic reverb', () => {
  assert.equal(BIHARMONIC_ETA_NUM, 610);
  assert.equal(TIER1_BASE_F11, 89);
  assert.equal(TIER1_MAX_DEPTH, 9);
  assert.equal(CSP_PRIORITIES.F50, 12586269025n);
  assert.equal(CSP_PRIORITIES.F25, 75025n);
  assert.equal(CSP_PRIORITIES.F2, 1n);
  assert.equal(FIB_U64[92], 7540113804746346429n);

  const entropyInterop = inspectReadOnlyEntropyInterop();
  assert.equal(entropyInterop.hasStreamCodec, true);
  assert.equal(entropyInterop.roundTripOk, true);

  // Golay-24 [24, 12, 8] error correction (0, 1, 2, 3 bits) & 4-bit detection
  for (const data12 of [0x000, 0xFFF, 0xA5A, 0x3C7, 0x91E]) {
    const cw = encodeGolay24(data12);
    const dec0 = decodeGolay24(cw);
    assert.equal(dec0.uncorrectable, false);
    assert.equal(dec0.errorsCorrected, 0);
    assert.equal(dec0.data12, data12);

    for (let b = 0; b < 24; b++) {
      const dec1 = decodeGolay24((cw ^ (1 << b)) >>> 0);
      assert.equal(dec1.uncorrectable, false);
      assert.equal(dec1.errorsCorrected, 1);
      assert.equal(dec1.data12, data12);
    }

    for (let idx = 0; idx < 12; idx++) {
      const b1 = idx;
      const b2 = (idx + 7) % 24;
      const dec2 = decodeGolay24((cw ^ (1 << b1) ^ (1 << b2)) >>> 0);
      assert.equal(dec2.uncorrectable, false);
      assert.equal(dec2.errorsCorrected, 2);
      assert.equal(dec2.data12, data12);
    }

    const triples = [[0, 5, 19], [1, 11, 22], [3, 12, 23], [4, 9, 17], [6, 14, 20]];
    for (const [b1, b2, b3] of triples) {
      const dec3 = decodeGolay24((cw ^ (1 << b1) ^ (1 << b2) ^ (1 << b3)) >>> 0);
      assert.equal(dec3.uncorrectable, false);
      assert.equal(dec3.errorsCorrected, 3);
      assert.equal(dec3.data12, data12);
    }

    const quads = [[0, 1, 2, 3], [0, 5, 11, 19], [2, 8, 15, 23]];
    for (const [b1, b2, b3, b4] of quads) {
      const dec4 = decodeGolay24((cw ^ (1 << b1) ^ (1 << b2) ^ (1 << b3) ^ (1 << b4)) >>> 0);
      assert.equal(dec4.uncorrectable, true);
    }
  }

  // Tier-0 header pack/unpack
  const hdrPacked = packTier0Header({
    lockW1SyncOffset: 26,
    dormantEquilibrium: true,
    topologyB: true,
    ltvHorn: false,
    filterOrderK: 3,
  });
  const hdrUnpacked = unpackTier0Header(hdrPacked.codeword24);
  assert.equal(hdrUnpacked.lockW1SyncOffset, 26);
  assert.equal(hdrUnpacked.dormantEquilibrium, true);
  assert.equal(hdrUnpacked.topologyB, true);
  assert.equal(hdrUnpacked.ltvHorn, false);
  assert.equal(hdrUnpacked.filterOrderK, 3);
  assert.equal(hdrUnpacked.uncorrectable, false);

  // Tier-1 widened T_{F_11} depth d = 9 exceeding 2^53
  const tier1Path9 = [88, 77, 66, 55, 44, 33, 22, 11, 88];
  const encT1 = encodeTier1TreeAddress(tier1Path9, 9);
  assert.equal(encT1.depth, 9);
  assert.ok(encT1.addressU64 > (1n << 53n), `expected Tier-1 d=9 address > 2^53, got ${encT1.addressU64}`);
  const packedT1 = packU64ToVec2(encT1.addressU64);
  assert.equal(packedT1.lo, encT1.lo);
  assert.equal(packedT1.hi, encT1.hi);
  assert.equal(unpackVec2ToU64(encT1.lo, encT1.hi), encT1.addressU64);

  const dmStep = divMod89Vec2(encT1.lo, encT1.hi);
  assert.equal(dmStep.rem, 88);
  assert.equal(unpackVec2ToU64(dmStep.qLo, dmStep.qHi) * 89n + BigInt(dmStep.rem), encT1.addressU64);

  const decT1 = decodeTier1TreeAddress(encT1.lo, encT1.hi, 9);
  assert.deepEqual(decT1.pathDigits, tier1Path9);
  assert.equal(decT1.addressU64, encT1.addressU64);

  const zeckTestVal = encT1.addressU64 + 1n;
  const zBits = encodeZeckendorfU64Bits(zeckTestVal);
  assert.ok(zBits.endsWith('11'));
  const zDec = decodeZeckendorfU64Bits(zBits, 0);
  assert.equal(zDec.value, zeckTestVal);
  assert.equal(zDec.nextOffset, zBits.length);

  const lanes12 = Int32Array.from([0, 1, -1, 13, -21, 55, -89, 144, -233, 377, -610, 1292]);
  const frame = encodePatchWireFrame({
    header: {
      lockW1SyncOffset: 26,
      dormantEquilibrium: true,
      topologyB: true,
      ltvHorn: true,
      filterOrderK: 3,
    },
    tier1Path: tier1Path9,
    octaveLanes12: lanes12,
  });
  assert.equal(frame.lockW1SyncOffset, 26);
  assert.equal(frame.bitstream.slice(24, 26), '11');
  assert.equal(frame.bitstream.slice(-2), '11');

  const flipBits = new Set([0, 7, 19]);
  let corruptedHeaderBits = '';
  for (let i = 0; i < 24; i++) {
    const ch = frame.bitstream[i];
    corruptedHeaderBits += flipBits.has(i) ? (ch === '1' ? '0' : '1') : ch;
  }
  const corruptedBitstream = corruptedHeaderBits + frame.bitstream.slice(24);
  const decFrame = decodePatchWireFrame(corruptedBitstream);
  assert.equal(decFrame.header.errorsCorrected, 3);
  assert.equal(decFrame.header.uncorrectable, false);
  assert.equal(decFrame.header.dormantEquilibrium, true);
  assert.equal(decFrame.header.topologyB, true);
  assert.equal(decFrame.header.ltvHorn, true);
  assert.equal(decFrame.header.filterOrderK, 3);
  assert.equal(decFrame.lockW1SyncOffset, 26);
  assert.equal(decFrame.lockW1SyncValid, true);
  assert.equal(decFrame.trailingSentinelValid, true);
  assert.equal(decFrame.tier1AddressU64, encT1.addressU64);
  assert.equal(decFrame.tier1Depth, 9);
  assert.deepEqual(decFrame.pathDigits, tier1Path9);
  assert.deepEqual(Array.from(decFrame.octaveLanes12), Array.from(lanes12));

  const zeroIn = new Int32Array(4);
  const mat = [];
  for (let col = 0; col < 4; col++) {
    const st = new Int32Array(4);
    st[col] = M18;
    stepBiharmonicReverbBus(st, zeroIn);
    mat.push(Array.from(st));
  }
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      assert.equal(mat[r][c], mat[c][r], `biharmonic reverb operator not symmetric at (${r}, ${c})`);
    }
  }

  const revState = Int32Array.from([2000, -1500, 1000, -500]);
  let prevRevE =
    revState[0] * revState[0] +
    revState[1] * revState[1] +
    revState[2] * revState[2] +
    revState[3] * revState[3];
  for (let t = 0; t < 64; t++) {
    stepBiharmonicReverbBus(revState, zeroIn);
    const curRevE =
      revState[0] * revState[0] +
      revState[1] * revState[1] +
      revState[2] * revState[2] +
      revState[3] * revState[3];
    assert.ok(curRevE <= prevRevE, `biharmonic reverb energy increased at tick ${t}: ${curRevE} > ${prevRevE}`);
    prevRevE = curRevE;
  }
  assert.ok(prevRevE < 1000, `expected passive biharmonic decay over 64 ticks, remaining energy=${prevRevE}`);
});

test('Gate ABI-1 & ABI-2 + Gate FRV5: Dawn Metal WebGPU compute dispatch (batch_size = 4) with 0-ULP CPU/GPU parity', async () => {
  assert.equal(VOICE_WORDS, 140);
  assert.equal(VOICE_VEC4_COUNT, 35);
  assert.equal(VOICE_BYTES, 560);

  const batchSize = 4;
  const stepsPerDispatch = 8;
  const cpuBatch = allocateVoiceBatchBuffer(batchSize);
  assert.equal(cpuBatch.buffer.byteLength, 2240);
  assert.equal(cpuBatch.u32.length, 560);

  const tier1Path9 = [88, 77, 66, 55, 44, 33, 22, 11, 88];
  const expectedFoldedSym = decodeTier1TreeAddress(
    encodeTier1TreeAddress(tier1Path9, 9).lo,
    encodeTier1TreeAddress(tier1Path9, 9).hi,
    9
  ).foldedSymbol;

  initVoiceStruct(cpuBatch.u32, 0, {
    batchIdx: 0,
    cassiniTick: 0,
    filterOrderK: 2,
    inputSample: 1440,
    seqMask: makeSequencyMask('LP', { cutoff: 4 }, 16),
    tier1Path: tier1Path9,
    tier1Depth: 9,
    topologySelector: 0,
    radius: 2400,
    b0: M18,
    b1: 0,
    b2: 0,
  });

  initVoiceStruct(cpuBatch.u32, 1, {
    batchIdx: 1,
    cassiniTick: 100,
    flags: FLAG_TOPOLOGY_B_HURWITZ | FLAG_ENABLE_LTV_HORN,
    filterOrderK: 1,
    inputSample: -1200,
    seqMask: makeSequencyMask('BP', { lowCut: 2, highCut: 7 }, 16),
    tier1Path: [12, 34, 56, 78],
    tier1Depth: 4,
    topologySelector: 1,
    ruCos: 2238,
    ruSin: 1292,
    ltvAlpha: 120,
    ltvDAlpha: 37,
    radius: 2500,
  });

  initVoiceStruct(cpuBatch.u32, 2, {
    batchIdx: 2,
    cassiniTick: 250,
    flags: FLAG_FORCE_FIR_FALLBACK,
    filterOrderK: 3,
    inputSample: 900,
    seqMask: makeSequencyMask('HP', { cutoff: 8 }, 16),
    tier1Path: [5, 13, 21],
    tier1Depth: 3,
    topologySelector: 0,
    radius: 0,
    b0: 6000,
    b1: -5000,
    b2: 4000,
  });

  initVoiceStruct(cpuBatch.u32, 3, {
    batchIdx: 3,
    cassiniTick: 777,
    flags: FLAG_LOCK_W2_DORMANT,
    filterOrderK: 1,
    inputSample: 1337,
    radius: 2400,
  });

  const gpuInitVoices = new Uint32Array(cpuBatch.u32);
  const gpuInitCsp = new Uint32Array(4);

  stepVoiceBatchCpu(cpuBatch.u32, batchSize, cpuBatch.cspLanes, COS_Q16, stepsPerDispatch);

  const ok = await initWebGPU(runtime);
  assert.equal(ok, true, 'initWebGPU(runtime) failed to acquire Dawn Metal WebGPU device');
  const device = runtime.device;
  assert.ok(device, 'runtime.device is null after initWebGPU');

  const wgslSource = fs.readFileSync(
    new URL('../../engine/wgsl_libs/manifold_factory_pnmf.wgsl', import.meta.url),
    'utf8'
  );

  const buffersToDestroy = [];
  try {
    device.pushErrorScope('validation');
    const shaderModule = device.createShaderModule({ code: wgslSource });
    if (typeof shaderModule.getCompilationInfo === 'function') {
      const compInfo = await shaderModule.getCompilationInfo();
      const compErrors = compInfo.messages.filter((m) => m.type === 'error');
      assert.equal(
        compErrors.length,
        0,
        `WGSL compilation errors: ${compErrors.map((e) => `L${e.lineNum}:${e.linePos} ${e.message}`).join('; ')}`
      );
    }

    const bindGroupLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
    const pipeline = device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: shaderModule, entryPoint: 'main' },
    });

    const voicesBuf = device.createBuffer({
      size: gpuInitVoices.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const cspBuf = device.createBuffer({
      size: gpuInitCsp.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const dispatchParams = Uint32Array.from([batchSize, stepsPerDispatch, 0, 0]);
    const paramsBuf = device.createBuffer({
      size: dispatchParams.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const lutBuf = device.createBuffer({
      size: COS_Q16.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const voiceReadBuf = device.createBuffer({
      size: gpuInitVoices.byteLength,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const cspReadBuf = device.createBuffer({
      size: gpuInitCsp.byteLength,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    buffersToDestroy.push(voicesBuf, cspBuf, paramsBuf, lutBuf, voiceReadBuf, cspReadBuf);

    device.queue.writeBuffer(voicesBuf, 0, gpuInitVoices);
    device.queue.writeBuffer(cspBuf, 0, gpuInitCsp);
    device.queue.writeBuffer(paramsBuf, 0, dispatchParams);
    device.queue.writeBuffer(lutBuf, 0, COS_Q16);

    const bindGroup = device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: voicesBuf } },
        { binding: 1, resource: { buffer: cspBuf } },
        { binding: 2, resource: { buffer: paramsBuf } },
        { binding: 3, resource: { buffer: lutBuf } },
      ],
    });

    const encoder = device.createCommandEncoder();
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(pipeline);
    computePass.setBindGroup(0, bindGroup);
    computePass.dispatchWorkgroups(Math.ceil(batchSize / 64));
    computePass.end();

    encoder.copyBufferToBuffer(voicesBuf, 0, voiceReadBuf, 0, gpuInitVoices.byteLength);
    encoder.copyBufferToBuffer(cspBuf, 0, cspReadBuf, 0, gpuInitCsp.byteLength);
    device.queue.submit([encoder.finish()]);

    const valErr = await device.popErrorScope();
    assert.equal(valErr, null, `WebGPU validation error: ${valErr ? valErr.message : ''}`);

    await voiceReadBuf.mapAsync(GPUMapMode.READ);
    const gpuVoicesOut = new Uint32Array(voiceReadBuf.getMappedRange()).slice();
    voiceReadBuf.unmap();

    await cspReadBuf.mapAsync(GPUMapMode.READ);
    const gpuCspOut = new Uint32Array(cspReadBuf.getMappedRange()).slice();
    cspReadBuf.unmap();

    for (let i = 0; i < cpuBatch.u32.length; i++) {
      const vIdx = Math.floor(i / VOICE_WORDS);
      const wIdx = i % VOICE_WORDS;
      assert.equal(
        gpuVoicesOut[i],
        cpuBatch.u32[i],
        `0-ULP voice parity mismatch at voice ${vIdx} word ${wIdx}: GPU=0x${gpuVoicesOut[i].toString(16)}, CPU=0x${cpuBatch.u32[i].toString(16)}`
      );
    }

    for (let lane = 0; lane < 4; lane++) {
      assert.equal(
        gpuCspOut[lane],
        cpuBatch.cspLanes[lane],
        `0-ULP CSP lane ${lane} mismatch: GPU=${gpuCspOut[lane]}, CPU=${cpuBatch.cspLanes[lane]}`
      );
    }

    assert.equal(gpuVoicesOut[0 * VOICE_WORDS + 5], 8);
    assert.equal(gpuVoicesOut[0 * VOICE_WORDS + 133], expectedFoldedSym);
    assert.notEqual(gpuVoicesOut[0 * VOICE_WORDS + 134], 0);

    assert.equal(gpuVoicesOut[1 * VOICE_WORDS + 5], 108);
    assert.equal(gpuVoicesOut[1 * VOICE_WORDS + 114], 120 + 8 * 37);

    assert.equal(gpuVoicesOut[2 * VOICE_WORDS + 5], 258);
    assert.equal(gpuVoicesOut[2 * VOICE_WORDS + 116], 3);

    assert.equal(gpuVoicesOut[3 * VOICE_WORDS + 135], stepsPerDispatch);
    assert.equal(gpuVoicesOut[3 * VOICE_WORDS + 5], 777);
    assert.equal(gpuVoicesOut[3 * VOICE_WORDS + 134], 0);

    assert.equal(gpuCspOut[2], 3 * stepsPerDispatch);
    assert.equal(gpuCspOut[3], 0b0111);
  } finally {
    for (const buf of buffersToDestroy) {
      buf.destroy();
    }
    if (typeof device.destroy === 'function') {
      device.destroy();
    }
    runtime.device = null;
  }
});
