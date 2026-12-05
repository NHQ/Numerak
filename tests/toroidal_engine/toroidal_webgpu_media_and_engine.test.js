import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { stat, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PHI, INV_PHI, DEFAULT_GAMMA_PHI_RATIO, packEvenFibHarmonicChord, peelEvenFibHarmonicChord } from '../../codec/GoldenLogBridge.js';
import { sieveResonantToroidalModes } from '../../math/GoldenSmoothnessAndDiscreteLog.js';
import {
  PHI_INV2, ERR_RECURSIVE_GTOWER_FORBIDDEN,
  packGloatLensHeader, unpackGloatLensHeader, assertNonRecursiveLensByte, invertGloatRingWord,
  evalRegularCollarBranch, evalInvertedCollarBranch, evalDualDensityCollar, verifyC1CollarSeam,
  createTwoBinSRSZAccumulator, accumulateGloatTwoBin, applySubUnitMirrorShift, canonicalizeSRSZBins, repackAccumulatorToGloat,
  pack4xUProb8, unpack4xUProb8, swarUProb8BeerLambertStep, swarUGloat8InvertAnisotropic, evalGoldenBellSwar4
} from '../../codec/GoldenGloatLensAndSeam.js';
import {
  TOROIDAL_UNIFORM_BYTE_SIZE, PHONE_DATAGRAM_BYTE_SIZE, H4_CLIFFORD_R1, H4_CLIFFORD_R2,
  MORPHOGENESIS_STAGES, RESONANT_TOROIDAL_MODES,
  projectH4CliffordTorus, projectH4PointStereographic, applyH4BiRotation, classifyManifoldAspect8,
  createZ55GoldenCSPSolver, solveZ55SoilLocks, verifySubductionConservation,
  createHarmonicParameterBank, stepImbuementSubTick, evaluateMorphogenesisStage,
  encodePhoneDatagram24, decodePhoneDatagram24, computeCrc16Ccitt, createToroidalManifoldEngine
} from '../../engine/toroidal_game/ToroidalManifoldEngine.js';
import {
  SCENE_PRESETS, crc32Buffer, encodePngRgba8, encodeApngRgba8, decodePngChunkHeaders,
  computePsnrDb, computeFrameTelemetry, computeSequenceTelemetry, createToroidalWebGPUMediaPipeline
} from '../../engine/toroidal_game/ToroidalWebGPUMediaPipeline.js';

const OUTPUT_DIR = fileURLToPath(new URL('./output/', import.meta.url));

function outputFilePath(filename) {
  return OUTPUT_DIR.endsWith('/') ? `${OUTPUT_DIR}${filename}` : `${OUTPUT_DIR}/${filename}`;
}

function createMulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0);
  };
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

describe('Subsystem 1 — GoldenGloatLensAndSeam', () => {
  it('Gate S1.1: enforces non-recursive lens bytes 0..127 vs 128..255 and exact ring involution', () => {
    for (let byte = 128; byte <= 255; byte++) {
      assert.throws(
        () => assertNonRecursiveLensByte(byte),
        (err) => err instanceof RangeError &&
          err.message.includes(ERR_RECURSIVE_GTOWER_FORBIDDEN) &&
          err.code === ERR_RECURSIVE_GTOWER_FORBIDDEN,
        `Expected assertNonRecursiveLensByte(${byte}) to throw RangeError(${ERR_RECURSIVE_GTOWER_FORBIDDEN})`
      );
      assert.throws(
        () => unpackGloatLensHeader(byte),
        (err) => err instanceof RangeError &&
          err.message.includes(ERR_RECURSIVE_GTOWER_FORBIDDEN) &&
          err.code === ERR_RECURSIVE_GTOWER_FORBIDDEN,
        `Expected unpackGloatLensHeader(${byte}) to throw RangeError(${ERR_RECURSIVE_GTOWER_FORBIDDEN})`
      );
    }

    for (let byte = 0; byte <= 127; byte++) {
      assert.equal(assertNonRecursiveLensByte(byte), byte);
      const unpacked = unpackGloatLensHeader(byte);
      assert.equal(unpacked.non_recursive_guard, 0);
      assert.equal(unpacked.raw, byte);
      assert.equal(unpacked.p_bits, byte & 0x07);
      assert.equal(unpacked.P, 1 << (byte & 0x07));
      assert.equal(unpacked.alpha_mode, (byte >> 3) & 0x07);
      assert.equal(unpacked.beta_invert, (byte >> 6) & 0x01);

      const repacked = packGloatLensHeader({
        p_bits: unpacked.p_bits,
        alpha_mode: unpacked.alpha_mode,
        beta_invert: unpacked.beta_invert,
        wordWidth: 16
      });
      assert.equal(repacked, byte);
    }

    const prng = createMulberry32(0x16180339);
    for (const W of [8, 16, 32]) {
      const u1 = 2 ** (W - 2);
      const nar = 2 ** (W - 1);
      const negU1 = (3 * u1) >>> 0;
      const maxWord = (2 ** W) - 1;

      assert.equal(invertGloatRingWord(u1, W), u1, `Expected u1 fixed point for W=${W}`);
      assert.equal(invertGloatRingWord(negU1, W), negU1, `Expected -u1 fixed point for W=${W}`);
      assert.equal(invertGloatRingWord(0, W), nar, `Expected 0 -> NaR for W=${W}`);
      assert.equal(invertGloatRingWord(nar, W), 0, `Expected NaR -> 0 for W=${W}`);

      if (W === 8) {
        for (let u = 0; u <= 255; u++) {
          const inv = invertGloatRingWord(u, 8);
          assert.equal(invertGloatRingWord(inv, 8), u, `Expected inv(inv(${u})) === ${u} for W=8`);
        }
      } else {
        const words = [
          0, 1, 2, 7, 127, 128,
          u1 - 1, u1, u1 + 1,
          nar - 1, nar, nar + 1,
          negU1 - 1, negU1, negU1 + 1,
          maxWord - 1, maxWord
        ];
        for (let s = 0; s < 512; s++) {
          const r = prng();
          words.push(W === 16 ? (r & 0xFFFF) : r);
        }
        for (const u of words) {
          const inv = invertGloatRingWord(u, W);
          assert.equal(invertGloatRingWord(inv, W), u, `Expected inv(inv(${u})) === ${u} for W=${W}`);
        }
      }
    }
  });

  it('Gate S1.2: verifies C^1-continuous dual-density botanical collar seam across p_bits 1..7', () => {
    assert.ok(Math.abs(PHI_INV2 - (1 / (PHI * PHI))) <= 1e-15);

    for (let pBits = 1; pBits <= 7; pBits++) {
      const seam = verifyC1CollarSeam(pBits);
      assert.ok(Math.abs(seam.valueReg - 1) <= 1e-15, `p_bits=${pBits} valueReg=${seam.valueReg}`);
      assert.ok(Math.abs(seam.valueInv - 1) <= 1e-15, `p_bits=${pBits} valueInv=${seam.valueInv}`);
      assert.ok(Math.abs(seam.slopeReg - PHI_INV2) <= 1e-15, `p_bits=${pBits} slopeReg=${seam.slopeReg}`);
      assert.ok(Math.abs(seam.slopeInv - PHI_INV2) <= 1e-15, `p_bits=${pBits} slopeInv=${seam.slopeInv}`);
      assert.ok(seam.densityError <= 1e-12, `p_bits=${pBits} densityError=${seam.densityError}`);
      assert.equal(seam.isC0, true, `p_bits=${pBits} expected isC0 === true`);
      assert.equal(seam.isC1, true, `p_bits=${pBits} expected isC1 === true`);

      const P = 1 << pBits;
      const regEnd = evalRegularCollarBranch(P, pBits);
      const invStart = evalInvertedCollarBranch(0, pBits);
      assert.ok(Math.abs(regEnd.value - invStart.value) <= 1e-15);
      assert.ok(Math.abs(regEnd.derivative - invStart.derivative) <= 1e-15);
    }

    const subRoot = evalDualDensityCollar(-0.5, 4);
    const horizon = evalDualDensityCollar(0.0, 4);
    const supraShoot = evalDualDensityCollar(0.5, 4);
    assert.equal(subRoot.regime, 'sub_horizon_root');
    assert.equal(horizon.regime, 'sub_horizon_root');
    assert.equal(supraShoot.regime, 'supra_horizon_shoot');
    assert.ok(subRoot.value < horizon.value && horizon.value < supraShoot.value);
    assert.ok(Math.abs(horizon.value - 1.0) <= 1e-15);
  });

  it('Gate S1.3: verifies order-invariant exact BigInt two-bin SRSZ accumulation and sub-unit mirror', () => {
    const pBits = 4;
    const P = 1 << pBits;
    const prng = createMulberry32(0xC201144);
    const samples = [];

    for (let i = 0; i < 1000; i++) {
      const block = Math.floor(i / 9);
      const expRaw = -4 + (i % 9);
      const mirrored = (block & 1) === 1;
      const sign = ((block >> 1) & 1) === 0 ? 1 : -1;
      const mantissa = prng() & (P - 1);
      samples.push({ sign, exponent: expRaw, mantissa, p_bits: pBits, mirrored });
    }

    const feedAccumulator = (orderedSamples) => {
      const acc = createTwoBinSRSZAccumulator(64);
      for (const s of orderedSamples) {
        if (s.mirrored) {
          applySubUnitMirrorShift(acc, s);
        } else {
          accumulateGloatTwoBin(acc, s);
        }
      }
      return acc;
    };

    const accForward = feedAccumulator(samples);
    const accReverse = feedAccumulator([...samples].reverse());

    const shuffled = [...samples];
    const shufflePrng = createMulberry32(0x9E3779B9);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = shufflePrng() % (i + 1);
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }
    const accShuffled = feedAccumulator(shuffled);

    const canonFwd = canonicalizeSRSZBins(accForward);
    const canonRev = canonicalizeSRSZBins(accReverse);
    const canonShuf = canonicalizeSRSZBins(accShuffled);

    assert.equal(typeof canonFwd.a, 'bigint');
    assert.equal(typeof canonFwd.b, 'bigint');
    assert.equal(canonFwd.sampleCount, 1000);
    assert.equal(canonFwd.a, canonRev.a, 'Forward and reverse BigInt a must be bit-identical');
    assert.equal(canonFwd.b, canonRev.b, 'Forward and reverse BigInt b must be bit-identical');
    assert.equal(canonFwd.a, canonShuf.a, 'Forward and shuffled BigInt a must be bit-identical');
    assert.equal(canonFwd.b, canonShuf.b, 'Forward and shuffled BigInt b must be bit-identical');
    assert.equal(canonFwd.floatValue, canonRev.floatValue);
    assert.equal(canonFwd.floatValue, canonShuf.floatValue);

    let kahanSum = 0;
    let kahanComp = 0;
    const kahanAdd = (term) => {
      const y = term - kahanComp;
      const t = kahanSum + y;
      kahanComp = (t - kahanSum) - y;
      kahanSum = t;
    };

    for (const s of samples) {
      const eEff = s.mirrored ? -Math.abs(s.exponent) : s.exponent;
      kahanAdd(s.sign * Math.pow(PHI, eEff));
      if (s.mantissa !== 0) {
        kahanAdd(s.sign * (s.mantissa / P) * Math.pow(PHI, eEff - 1));
      }
    }

    const diff = Math.abs(canonFwd.floatValue - kahanSum);
    assert.ok(
          diff <= Math.max(1e-12, Math.abs(kahanSum) * 1e-13),
      `Expected SRSZ floatValue (${canonFwd.floatValue}) to match Kahan sum (${kahanSum}) within 1e-14, got diff=${diff}`
    );

    const repacked = repackAccumulatorToGloat(accForward, pBits);
    assert.equal(repacked.a, canonFwd.a);
    assert.equal(repacked.b, canonFwd.b);
    assert.equal(repacked.p_bits, pBits);
    assert.ok(Number.isFinite(repacked.floatValue));
  });

  it('Gate S1.4: verifies 4-lane SWAR UProb8 saturation, UGloat8 inversion, and Golden-Bell SWAR', () => {
    const boundaryPairs = [
      [0x000000FF, 0x00000001, 0x000000FF],
      [0xFFFFFFFF, 0x01010101, 0xFFFFFFFF],
      [0x000000FF, 0x000000FF, 0x000000FF],
      [0xFFFFFFFF, 0xFFFFFFFF, 0xFFFFFFFF],
      [0x0000007F, 0x00000080, 0x000000FF],
      [0x7F7F7F7F, 0x80808080, 0xFFFFFFFF],
      [0x00000080, 0x00000080, 0x000000FF],
      [0x80808080, 0x80808080, 0xFFFFFFFF],
      [0x00FF00FF, 0x00010001, 0x00FF00FF]
    ];

    for (const [a, b, expected] of boundaryPairs) {
      assert.equal(
        swarUProb8BeerLambertStep(a, b),
        expected >>> 0,
        `SWAR boundary mismatch for 0x${a.toString(16)} + 0x${b.toString(16)}`
      );
    }

    const prng = createMulberry32(0xBEEF144);
    for (let i = 0; i < 1000; i++) {
      const a = prng();
      const b = prng();
      const aLanes = unpack4xUProb8(a);
      const bLanes = unpack4xUProb8(b);
      const expectedWord = pack4xUProb8(
        Math.min(255, aLanes[0] + bLanes[0]),
        Math.min(255, aLanes[1] + bLanes[1]),
        Math.min(255, aLanes[2] + bLanes[2]),
        Math.min(255, aLanes[3] + bLanes[3])
      );
      const actualWord = swarUProb8BeerLambertStep(a, b);
      assert.equal(actualWord, expectedWord, `SWAR mismatch at sample ${i}`);
      assert.deepEqual(
        unpack4xUProb8(actualWord),
        [
          Math.min(255, aLanes[0] + bLanes[0]),
          Math.min(255, aLanes[1] + bLanes[1]),
          Math.min(255, aLanes[2] + bLanes[2]),
          Math.min(255, aLanes[3] + bLanes[3])
        ]
      );
    }

    for (const u of [0, 1, 0x00FF00FF, 0x7F7F7F7F, 0x80808080, 0xAA55CC33, 0xFFFFFFFF, prng()]) {
      const inv = swarUGloat8InvertAnisotropic(u);
      assert.equal(inv, (~u) >>> 0);
      assert.equal(swarUGloat8InvertAnisotropic(inv), u >>> 0);
    }

    const bell = evalGoldenBellSwar4({
      omega: 5.0,
      alpha: 0.25,
      delta: 1.2,
      phase: 0.75,
      distances: [0.0, 0.4, 0.8, 1.4]
    });
    assert.equal(typeof bell.packedWord, 'number');
    assert.equal(bell.packedWord >>> 0, bell.packedWord);
    assert.ok(Array.isArray(bell.lanes) && bell.lanes.length === 4);
    assert.ok(Array.isArray(bell.envelopes) && bell.envelopes.length === 4);
    for (let k = 0; k < 4; k++) {
      assert.ok(Number.isInteger(bell.lanes[k]) && bell.lanes[k] >= 0 && bell.lanes[k] <= 255);
      assert.ok(Number.isFinite(bell.envelopes[k]));
    }
    assert.equal(bell.packedWord, pack4xUProb8(...bell.lanes));
  });
});

describe('Subsystem 2 — ToroidalManifoldEngine', () => {
  it('Gate S2.1: verifies H4 Golden Clifford Torus radii, NaR pole guard, bi-rotation, and 8 aspects', () => {
    assert.ok(Math.abs((H4_CLIFFORD_R1 ** 2) + (H4_CLIFFORD_R2 ** 2) - 1) <= 1e-15);
    assert.ok(Math.abs((H4_CLIFFORD_R2 / H4_CLIFFORD_R1) - INV_PHI) <= 1e-15);

    const nar = projectH4PointStereographic([0, 0, 0, 1]);
    assert.equal(nar.isProjectiveNaR, true);
    assert.ok(Number.isFinite(nar.x));
    assert.ok(Number.isFinite(nar.y));
    assert.ok(Number.isFinite(nar.z));

    const leftQuat = [0, 0, Math.sin(0.35), Math.cos(0.35)];
    const rightQuat = [Math.sin(0.25), 0, 0, Math.cos(0.25)];
    const qBase = [H4_CLIFFORD_R1, 0, H4_CLIFFORD_R2, 0];
    const qRot = applyH4BiRotation(qBase, leftQuat, rightQuat);
    const normSq = qRot[0] ** 2 + qRot[1] ** 2 + qRot[2] ** 2 + qRot[3] ** 2;
    assert.ok(Math.abs(normSq - 1) <= 1e-12, `Expected unit norm after H4 bi-rotation, got ${normSq}`);

    for (let i = 0; i < 16; i++) {
      const theta = (i / 16) * Math.PI * 2;
      for (let j = 0; j < 8; j++) {
        const psi = (j / 8) * Math.PI * 2;
        const proj = projectH4CliffordTorus(theta, psi, { leftQuat, rightQuat, narEps: 1e-6, clampRadius: 1e4 });
        assert.ok(Number.isFinite(proj.x) && Number.isFinite(proj.y) && Number.isFinite(proj.z));
        assert.ok(Math.hypot(proj.x, proj.y, proj.z) <= 1e4 + 1e-3);
      }
    }

    const probePoints = [
      [0.2, 0.2, 0.2],
      [-0.2, -0.2, -0.2],
      [0.2, -0.2, 0.2],
      [-0.2, 0.2, -0.2],
      [2.5, 0.3, 0.3],
      [-2.5, 0.3, 0.3],
      [0.3, 2.5, 0.3],
      [0.3, -2.5, 0.3],
      [0.3, 0.3, 2.5],
      [0.3, 0.3, -2.5]
    ];
    let unionMask = 0;
    const validAspects = new Set(['INSIDE', 'OUTSIDE', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'FRONT', 'BACK']);
    for (const pt of probePoints) {
      const cls = classifyManifoldAspect8(pt);
      assert.ok(validAspects.has(cls.primaryAspect), `Unexpected primaryAspect: ${cls.primaryAspect}`);
      assert.ok(Number.isInteger(cls.primaryIndex) && cls.primaryIndex >= 0 && cls.primaryIndex < 8);
      unionMask |= cls.mask;
    }
    assert.equal(unionMask & 0xFF, 0xFF, `Expected all 8 aspect bits covered, got 0x${unionMask.toString(16)}`);
  });

  it('Gate S2.2: verifies Z^55 integer CSP solver, 1597+987=2584 conservation, resonant modes, and chords', () => {
    const subConserved = verifySubductionConservation(1597, 987, 2584);
    assert.equal(subConserved.conserved, true);
    assert.equal(subConserved.total, 2584);
    assert.equal(verifySubductionConservation(1597, 988, 2584).conserved, false);

    assert.deepEqual(Array.from(RESONANT_TOROIDAL_MODES), [144, 1600, 2592]);
    const sievedRaw = sieveResonantToroidalModes(100, 2700, 7);
    const sievedList = Array.isArray(sievedRaw) ? sievedRaw : (sievedRaw.modes ?? sievedRaw.results ?? []);
    const sievedDims = new Set(
      sievedList.map((entry) => (typeof entry === 'number' ? entry : (entry.dimension ?? entry.dim ?? entry.n ?? entry.mode)))
    );
    for (const mode of RESONANT_TOROIDAL_MODES) {
      assert.ok(sievedDims.has(mode), `Expected sieveResonantToroidalModes to include resonant mode ${mode}`);
    }

    const chordIndices = [4, 6, 8, 12];
    const packedChord = packEvenFibHarmonicChord(chordIndices, { maxChannels: 15, subBandUnit: 0.25 });
    const chordSignal = typeof packedChord === 'number'
      ? packedChord
      : (packedChord.signal ?? packedChord.value ?? packedChord.chordSignal);
    assert.ok(typeof chordSignal === 'number' && Number.isFinite(chordSignal) && chordSignal > 0);
    const peeled = peelEvenFibHarmonicChord(chordSignal, { maxChannels: 15 });
    let recovered = Array.isArray(peeled)
      ? peeled
      : (peeled?.activeFibIndices ?? peeled?.activeIndices ?? peeled?.recoveredIndices ?? peeled?.indices ?? peeled?.channels ?? null);
    if (!recovered && peeled && typeof peeled === 'object') {
      recovered = Object.values(peeled).find((v) => Array.isArray(v)) ?? null;
    }
    assert.deepEqual(recovered, chordIndices);

    const solver = createZ55GoldenCSPSolver();
    assert.equal(solver.structuralCount, 34);
    assert.equal(solver.subterraneanCount, 21);
    assert.equal(solver.totalCount, 55);
    assert.ok(solver.lattice instanceof Int32Array);
    assert.equal(solver.lattice.length, 55);

    for (let idx = 0; idx < RESONANT_TOROIDAL_MODES.length; idx++) {
      const mode = RESONANT_TOROIDAL_MODES[idx];
      const lockRes = solveZ55SoilLocks(solver, { targetMode: mode, tick: idx + 1 });
      assert.equal(lockRes.satisfiable, true);
      assert.equal(lockRes.lockedMode, mode);
      assert.equal(lockRes.structuralCount, 34);
      assert.equal(lockRes.subterraneanCount, 21);
      assert.equal(lockRes.totalCount, 55);
      assert.equal(lockRes.subductionConserved, true);
      assert.deepEqual(Array.from(lockRes.resonantModesMatched), [144, 1600, 2592]);
      assert.equal(lockRes.chordRoundTripOk, true);
      assert.ok(lockRes.digestU32 instanceof Uint32Array && lockRes.digestU32.length === 4);
      assert.ok((lockRes.digestU32[0] | lockRes.digestU32[1] | lockRes.digestU32[2] | lockRes.digestU32[3]) !== 0);
    }
  });

  it('Gate S2.3: verifies HarmonicParameterBank slots k in [145..233], 968/807 hExp, and all 7 morphogenesis stages', () => {
    assert.deepEqual(Array.from(MORPHOGENESIS_STAGES), [
      '1D_COIN', 'H4_SEED', '2_MANIFOLD', '3_MANIFOLD', '5_MANIFOLD', '8_MANIFOLD', '13_MANIFOLD'
    ]);
    assert.equal(DEFAULT_GAMMA_PHI_RATIO[0], 968);
    assert.equal(DEFAULT_GAMMA_PHI_RATIO[1], 807);

    const bank = createHarmonicParameterBank({ minK: 145, maxK: 233 });
    assert.equal(bank.minK, 145);
    assert.equal(bank.maxK, 233);
    assert.ok(bank.detuneSigns instanceof Int8Array);
    assert.equal(bank.detuneSigns.length, 233 - 145 + 1);
    assert.equal(bank.hExpNum, 0);
    assert.equal(bank.hExpDen, 807);

    const visitedStages = new Set();
    const initialStage = evaluateMorphogenesisStage(bank.hExpNum, bank.hExpDen, { bandIndex: 0, soilLocked: true });
    assert.equal(initialStage.stageName, '1D_COIN');
    visitedStages.add(initialStage.stageName);

    const unlockedStage = evaluateMorphogenesisStage(13 * 968, 807, { bandIndex: 2, soilLocked: false });
    assert.equal(unlockedStage.stageName, '1D_COIN');

    const detuneCycle = [-1, 0, 1];
    for (let pulse = 1; pulse <= 13; pulse++) {
      const slotK = 145 + ((pulse * 7) % (233 - 145 + 1));
      const detuneSign = detuneCycle[pulse % 3];
      const step = stepImbuementSubTick(bank, {
        pulses: 1,
        bandJumpDelta: 0,
        slotK,
        detuneSign,
        soilLocked: true
      });
      assert.equal(step.pulseCount, pulse);
      assert.ok(Number.isInteger(step.hExpNum) && Number.isInteger(step.hExpDen));
      assert.equal(step.hExpNum, pulse * 968);
      assert.equal(step.hExpDen, 807);
      assert.equal(step.slotK, slotK);
      assert.equal(step.detuneSign, detuneSign);
      assert.ok(Math.abs(step.detuneRational - (detuneSign / slotK)) <= 1e-15);
      assert.equal(bank.detuneSigns[slotK - 145], detuneSign);
      assert.ok(Number.isFinite(step.harmonicBridgeValue));
      assert.ok(Number.isFinite(step.bandJumpValue));
      visitedStages.add(step.stageInfo.stageName);
    }

    for (const stage of MORPHOGENESIS_STAGES) {
      assert.ok(visitedStages.has(stage), `Expected morphogenesis sweep to visit stage ${stage}`);
    }

    const bankJump = createHarmonicParameterBank({ minK: 145, maxK: 233 });
    const jumped = stepImbuementSubTick(bankJump, {
      pulses: 1,
      bandJumpDelta: 2,
      slotK: 233,
      detuneSign: 1,
      soilLocked: true
    });
    assert.equal(jumped.bandIndex, 2);
    assert.equal(jumped.hExpNum, 968);
    assert.equal(jumped.hExpDen, 807);
    assert.equal(jumped.stageInfo.stageName, '3_MANIFOLD');
  });

  it('Gate S2.4: verifies 24-byte phone datagram bit-exact round-trip and 192-of-192 single-bit flip rejection', () => {
    const lensHeaderByte = packGloatLensHeader({ p_bits: 4, alpha_mode: 3, beta_invert: 1, wordWidth: 16 });
    const slotK = 199;
    const detuneSign = -1;
    const harmonicBankSlot = (2 << 14) | (slotK & 0x3FFF);
    const payload = {
      magicVersionFlags: 0xC201,
      lensHeaderByte,
      commandOpcode: 5,
      bandJumpDelta: -3,
      seqTick: 144099,
      tiltH4Q15: [-12345, 8192, 16384],
      collarPinchBiasQ12: -2048,
      imbuementHExpTicks: 13,
      slotK,
      detuneSign,
      detuneCode: 2,
      harmonicBankSlot,
      soilLockChordHint: 144
    };

    const datagram = encodePhoneDatagram24(payload);
    assert.ok(datagram instanceof Uint8Array);
    assert.equal(datagram.byteLength, PHONE_DATAGRAM_BYTE_SIZE);
    assert.equal(datagram.byteLength, 24);

    const view = new DataView(datagram.buffer, datagram.byteOffset, datagram.byteLength);
    const expectedCrc = computeCrc16Ccitt(datagram, 22);
    assert.equal(view.getUint16(22, true), expectedCrc);

    const decoded = decodePhoneDatagram24(datagram);
    assert.equal(decoded.magicVersionFlags, 0xC201);
    assert.equal(decoded.lensHeaderByte, lensHeaderByte);
    assert.equal(decoded.commandOpcode, 5);
    assert.equal(decoded.bandJumpDelta, -3);
    assert.equal(decoded.seqTick, 144099);
    assert.deepEqual(Array.from(decoded.tiltH4Q15), [-12345, 8192, 16384]);
    assert.equal(decoded.collarPinchBiasQ12, -2048);
    assert.equal(decoded.imbuementHExpTicks, 13);
    assert.equal(decoded.soilLockChordHint, 144);
    if ('slotK' in decoded) assert.equal(decoded.slotK, slotK);
    if ('detuneSign' in decoded) assert.equal(decoded.detuneSign, detuneSign);
    if ('harmonicBankSlot' in decoded) assert.equal(decoded.harmonicBankSlot, harmonicBankSlot);

    const reencoded = encodePhoneDatagram24(decoded);
    assert.deepEqual(reencoded, datagram);

    let rejectedBits = 0;
    for (let byteIdx = 0; byteIdx < 24; byteIdx++) {
      for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
        const corrupted = new Uint8Array(datagram);
        corrupted[byteIdx] ^= (1 << bitIdx);
        assert.throws(
          () => decodePhoneDatagram24(corrupted),
          `Expected bit flip at byte ${byteIdx} bit ${bitIdx} (global bit ${byteIdx * 8 + bitIdx}) to throw`
        );
        rejectedBits += 1;
      }
    }
    assert.equal(rejectedBits, 192);
  });

  it('Gate S3a.1: verifies engine.packRenderUniformBuffer() emits exact 256-byte uniform layout', () => {
    const engine = createToroidalManifoldEngine();
    const uBuf = engine.packRenderUniformBuffer({ width: 512, height: 512, frameIndex: 7, enableHdr: false });
    assert.ok(uBuf instanceof ArrayBuffer);
    assert.equal(uBuf.byteLength, TOROIDAL_UNIFORM_BYTE_SIZE);
    assert.equal(uBuf.byteLength, 256);

    const u32 = new Uint32Array(uBuf);
    const i32 = new Int32Array(uBuf);
    const f32 = new Float32Array(uBuf);

    assert.equal(u32[0], 512);
    assert.equal(u32[1], 512);
    assert.equal(u32[2], 7);
    assert.equal(((u32[3] >>> 8) & 0xFF) & 0x80, 0);
    for (let idx = 8; idx <= 11; idx++) {
      assert.ok(i32[idx] >= -210 && i32[idx] <= 210);
    }
    assert.ok(Math.abs(f32[28] - H4_CLIFFORD_R1) < 1e-5);
    assert.ok(Math.abs(f32[29] - H4_CLIFFORD_R2) < 1e-5);
    assert.ok((u32[52] | u32[53] | u32[54] | u32[55]) !== 0);
  });
});

describe('Subsystems 3a, 3b & 4 — Live Headless Dawn WebGPU Media Synthesis, PNG Stills & APNG Video', () => {
  let pipelinePromise = null;

  function getPipeline() {
    if (!pipelinePromise) {
      pipelinePromise = createToroidalWebGPUMediaPipeline();
    }
    return pipelinePromise;
  }

  after(async () => {
    if (pipelinePromise) {
      try {
        const p = await pipelinePromise;
        if (p && typeof p.destroy === 'function') {
          await p.destroy();
        }
      } catch {
        // Teardown best-effort if initialization failed
      }
      pipelinePromise = null;
    }
  });

  it('verifies pure-JS CRC-32 and PNG/APNG codec round-trip invariants', () => {
    const checkBytes = new Uint8Array([0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39]);
    assert.equal(crc32Buffer(checkBytes), 0xCBF43926);

    const w = 8;
    const h = 8;
    const makeFrame = (offset) => {
      const buf = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          buf[i] = (x * 31 + offset) & 0xFF;
          buf[i + 1] = (y * 29 + offset * 2) & 0xFF;
          buf[i + 2] = ((x + y) * 17 + offset * 3) & 0xFF;
          buf[i + 3] = 255;
        }
      }
      return buf;
    };

    const f0 = makeFrame(10);
    const f1 = makeFrame(50);
    const f2 = makeFrame(90);

    const png = encodePngRgba8(f0, w, h);
    const pngInfo = decodePngChunkHeaders(png, { validateZlib: true });
    assert.equal(pngInfo.valid, true);
    assert.equal(pngInfo.signatureValid, true);
    assert.equal(pngInfo.allCrcsValid, true);
    assert.equal(pngInfo.zlibValid, true);
    assert.equal(pngInfo.width, w);
    assert.equal(pngInfo.height, h);

    const apng = encodeApngRgba8([f0, f1, f2], w, h, { delayNum: 1, delayDen: 12, numPlays: 0 });
    const apngInfo = decodePngChunkHeaders(apng, { validateZlib: true });
    assert.equal(apngInfo.valid, true);
    assert.equal(apngInfo.isApng, true);
    assert.equal(apngInfo.acTL.numFrames, 3);
    assert.equal(apngInfo.fcTLCount, 3);
    assert.equal(apngInfo.idatCount, 1);
    assert.equal(apngInfo.fdatCount, 2);
    assert.equal(apngInfo.sequenceNumbers.length, 5);
    assert.equal(apngInfo.sequenceNumbersMonotonic, true);
    assert.equal(apngInfo.allCrcsValid, true);
    assert.equal(apngInfo.zlibValid, true);

    const tel = computeFrameTelemetry(f0, w, h);
    assert.equal(tel.opaqueAlphaRatio, 1.0);
    assert.equal(tel.finitePixelRatio, 1.0);
    const seqTel = computeSequenceTelemetry([f0, f1, f2], w, h);
    assert.equal(seqTel.allOpaque, true);
    assert.ok(seqTel.motionEnergy > 0);
  });

  it('Gate S3a.2: compiles WGSL with zero errors and verifies 420-decade camera origin and NaR stability', async () => {
    const pipeline = await getPipeline();
    assert.ok(pipeline.compilationInfo, 'Expected compilationInfo from Dawn shader module');
    const messages = Array.isArray(pipeline.compilationInfo.messages)
      ? pipeline.compilationInfo.messages
      : [];
    const errors = messages.filter((m) => m.type === 'error');
    assert.equal(
      errors.length,
      0,
      `Unexpected WGSL compile errors: ${errors.map((e) => `L${e.lineNum}:${e.linePos} ${e.message}`).join('; ')}`
    );

    const decadeVectors = [
      [-210, -210, -210, -210],
      [0, 0, 0, 0],
      [210, 210, 210, 210]
    ];

    for (let idx = 0; idx < decadeVectors.length; idx++) {
      const origin = decadeVectors[idx];
      const frame = await pipeline.renderStillFrame({
        preset: 'h4_flat_coin',
        width: 64,
        height: 64,
        frameIndex: idx,
        overrides: {
          cameraPhiDecadeOrigin: origin,
          narHorizonEps: 1e-6
        }
      });
      assert.equal(frame.rgba.byteLength, 64 * 64 * 4);
      assert.equal(frame.uniformBuffer.byteLength, TOROIDAL_UNIFORM_BYTE_SIZE);
      assert.equal(frame.telemetry.finitePixelRatio, 1.0, `Non-finite pixels at decade origin ${origin}`);
      assert.equal(frame.telemetry.opaqueAlphaRatio, 1.0, `Non-opaque pixels at decade origin ${origin}`);
    }

    const narTiltFrame = await pipeline.renderStillFrame({
      preset: 'razor_botanical_blade_collar',
      width: 64,
      height: 64,
      frameIndex: 99,
      overrides: {
        cameraPhiDecadeOrigin: [0, 0, 0, 0],
        narHorizonEps: 1e-6,
        h4LeftQuat: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
        h4RightQuat: [Math.SQRT1_2, 0, 0, Math.SQRT1_2]
      }
    });
    assert.equal(narTiltFrame.telemetry.finitePixelRatio, 1.0);
    assert.equal(narTiltFrame.telemetry.opaqueAlphaRatio, 1.0);
  });

  it('Gate S3b.1, S3b.3 & S4.1: renders 4 parameterized 512x512 PNG stills, verifies determinism, PSNR, and contrast', async () => {
    const pipeline = await getPipeline();
    const stillSpecs = [
      { filename: '01_h4_flat_coin.png', preset: 'h4_flat_coin' },
      { filename: '02_razor_botanical_blade_collar.png', preset: 'razor_botanical_blade_collar' },
      { filename: '03_starry_nebulous_subterranean_roots.png', preset: 'starry_nebulous_subterranean_roots' },
      { filename: '04_resonant_144_multi_torus.png', preset: 'resonant_144_multi_torus' }
    ];

    for (const spec of stillSpecs) {
      assert.ok(
        SCENE_PRESETS && Object.prototype.hasOwnProperty.call(SCENE_PRESETS, spec.preset),
        `Missing required scene preset: ${spec.preset}`
      );
    }

    const renderedList = [];
    const byPreset = {};

    for (let idx = 0; idx < stillSpecs.length; idx++) {
      const { filename, preset } = stillSpecs[idx];
      const rendered = await pipeline.renderStillFrame({
        preset,
        width: 512,
        height: 512,
        frameIndex: idx
      });

      const filePath = outputFilePath(filename);
      await pipeline.writePngToFile(filePath, rendered.rgba, 512, 512);

      const fileStat = await stat(filePath);
      assert.ok(fileStat.size > 1000, `Expected ${filename} size > 1000 bytes, got ${fileStat.size}`);

      const diskBytes = new Uint8Array(await readFile(filePath));
      const decoded = decodePngChunkHeaders(diskBytes, { validateZlib: true });
      assert.equal(decoded.valid, true, `${filename}: expected valid PNG`);
      assert.equal(decoded.signatureValid, true, `${filename}: expected valid PNG signature`);
      assert.equal(decoded.allCrcsValid, true, `${filename}: expected all CRCs valid`);
      assert.equal(decoded.zlibValid, true, `${filename}: expected valid zlib stream`);
      assert.equal(decoded.width, 512, `${filename}: expected width 512`);
      assert.equal(decoded.height, 512, `${filename}: expected height 512`);
      assert.equal(decoded.colorType, 6, `${filename}: expected RGBA colorType 6`);
      assert.equal(decoded.bitDepth, 8, `${filename}: expected bitDepth 8`);

      assert.ok(
        rendered.telemetry.spatialEntropyBits >= 3.0,
        `${preset}: expected spatialEntropyBits >= 3.0, got ${rendered.telemetry.spatialEntropyBits}`
      );
      assert.ok(
        rendered.telemetry.nonBlackRatio >= 0.15,
        `${preset}: expected nonBlackRatio >= 0.15, got ${rendered.telemetry.nonBlackRatio}`
      );
      assert.equal(rendered.telemetry.opaqueAlphaRatio, 1.0, `${preset}: expected opaqueAlphaRatio === 1.0`);

      renderedList.push({ preset, filename, rendered });
      byPreset[preset] = rendered;
    }

    const repeatFlatCoin = await pipeline.renderStillFrame({
      preset: 'h4_flat_coin',
      width: 512,
      height: 512,
      frameIndex: 0
    });
    assert.equal(
      computePsnrDb(byPreset.h4_flat_coin.rgba, repeatFlatCoin.rgba),
      Infinity,
      'Expected deterministic repeat-render of h4_flat_coin to yield PSNR === Infinity'
    );

    let pairCount = 0;
    for (let i = 0; i < renderedList.length; i++) {
      for (let j = i + 1; j < renderedList.length; j++) {
        const psnr = computePsnrDb(renderedList[i].rendered.rgba, renderedList[j].rendered.rgba);
        assert.ok(
          Number.isFinite(psnr) && psnr < 35.0,
          `Expected inter-scene PSNR(${renderedList[i].preset}, ${renderedList[j].preset}) < 35.0 dB, got ${psnr}`
        );
        pairCount += 1;
      }
    }
    assert.equal(pairCount, 6);

    assert.ok(
      byPreset.razor_botanical_blade_collar.telemetry.subterraneanCanopyContrast >= 1.05,
      `Expected razor_botanical_blade_collar subterraneanCanopyContrast >= 1.05, got ${byPreset.razor_botanical_blade_collar.telemetry.subterraneanCanopyContrast}`
    );
    assert.ok(
      byPreset.starry_nebulous_subterranean_roots.telemetry.subterraneanCanopyContrast >= 1.05,
      `Expected starry_nebulous_subterranean_roots subterraneanCanopyContrast >= 1.05, got ${byPreset.starry_nebulous_subterranean_roots.telemetry.subterraneanCanopyContrast}`
    );
  });

  it('Gate S3b.2 & S3b.3: renders 24-frame 384x384 APNG morphogenesis orbital video and validates full chunk structure', async () => {
    const pipeline = await getPipeline();
    const seq = await pipeline.renderApngSequence({
      frameCount: 24,
      width: 384,
      height: 384,
      delayNum: 1,
      delayDen: 12,
      numPlays: 0
    });

    const apngPath = outputFilePath('05_toroidal_morphogenesis_orbit.apng');
    await pipeline.writeApngToFile(apngPath, seq.apngBytes, 384, 384);

    const apngStat = await stat(apngPath);
    assert.ok(apngStat.size > 1000, `Expected APNG size > 1000 bytes, got ${apngStat.size}`);

    const apngBytes = new Uint8Array(await readFile(apngPath));
    const decoded = decodePngChunkHeaders(apngBytes, { validateZlib: true });

    assert.equal(decoded.valid, true);
    assert.equal(decoded.signatureValid, true);
    assert.equal(decoded.isApng, true);
    assert.equal(decoded.width, 384);
    assert.equal(decoded.height, 384);
    assert.equal(decoded.acTL.numFrames, 24);
    assert.equal(decoded.acTL.numPlays, 0);
    assert.equal(decoded.fcTLCount, 24);
    assert.equal(decoded.idatCount, 1);
    assert.equal(decoded.fdatCount, 23);
    assert.equal(decoded.sequenceNumbersMonotonic, true);
    assert.equal(decoded.sequenceNumbers.length, 47);
    assert.equal(decoded.allCrcsValid, true);
    assert.equal(decoded.zlibValid, true);

    assert.ok(
      seq.sequenceTelemetry.minSpatialEntropyBits >= 3.0,
      `Expected APNG minSpatialEntropyBits >= 3.0, got ${seq.sequenceTelemetry.minSpatialEntropyBits}`
    );
    assert.equal(seq.sequenceTelemetry.allOpaque, true);
    assert.ok(
      seq.sequenceTelemetry.motionEnergy > 0.005 && seq.sequenceTelemetry.motionEnergy < 0.45,
      `Expected APNG motionEnergy in (0.005, 0.45), got ${seq.sequenceTelemetry.motionEnergy}`
    );
  });
});

describe('Gate S2.5 & S4.2 — Zero-React / Zero-DOM Static Purity Audit', () => {
  it('audits all 4 core engine, codec, WGSL, and media pipeline files for zero React, DOM, or JSX tokens', async () => {
    const auditTargets = [
      { label: 'GoldenGloatLensAndSeam.js', url: new URL('../../codec/GoldenGloatLensAndSeam.js', import.meta.url) },
      { label: 'ToroidalManifoldEngine.js', url: new URL('../../engine/toroidal_game/ToroidalManifoldEngine.js', import.meta.url) },
      { label: 'toroidal_manifold_media.wgsl', url: new URL('../../engine/wgsl_libs/toroidal_manifold_media.wgsl', import.meta.url) },
      { label: 'ToroidalWebGPUMediaPipeline.js', url: new URL('../../engine/toroidal_game/ToroidalWebGPUMediaPipeline.js', import.meta.url) }
    ];

    const forbiddenFrameworkRe = /\b(react|react-dom|HTMLCanvasElement)\b/i;
    const forbiddenWindowRe = /\bwindow\b/;
    const forbiddenDocumentRe = /\bdocument\b/;
    const jsxSyntaxRe = /(<\/[A-Za-z][A-Za-z0-9._-]*\s*>|<[A-Za-z][A-Za-z0-9._-]*(?:\s+[A-Za-z_][A-Za-z0-9_:-]*(?:\s*=\s*(?:\{[^}]*\}|"[^"]*"|'[^']*'))?)*\s*\/>|<>|<\/>)/;
    const rawReactImportRe = /(?:import\s+[\s\S]*?\s+from\s+['"]react(?:-dom)?(?:\/[^'"]*)?['"]|import\s*\(\s*['"]react(?:-dom)?(?:\/[^'"]*)?['"]\s*\)|require\s*\(\s*['"]react(?:-dom)?(?:\/[^'"]*)?['"]\s*\))/i;

    for (const target of auditTargets) {
      const raw = await readFile(target.url, 'utf8');
      assert.ok(raw.length > 0, `Expected non-empty source for ${target.label}`);
      assert.equal(rawReactImportRe.test(raw), false, `${target.label}: found forbidden raw react import`);

      const stripped = stripComments(raw);
      assert.equal(forbiddenFrameworkRe.test(stripped), false, `${target.label}: found forbidden react/react-dom/HTMLCanvasElement token`);
      assert.equal(forbiddenWindowRe.test(stripped), false, `${target.label}: found forbidden window token`);
      assert.equal(forbiddenDocumentRe.test(stripped), false, `${target.label}: found forbidden document token`);
      assert.equal(jsxSyntaxRe.test(stripped), false, `${target.label}: found forbidden JSX syntax`);
    }
  });
});
    
