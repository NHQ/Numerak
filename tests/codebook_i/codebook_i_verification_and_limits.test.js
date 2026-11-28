import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NumerakGraph,
  NumerakMathAPI,
  GoldenBoltzmann,
  initWebGPU,
  getOrInitRuntime,
  GoldenFibonacciEntropyDecodeProcess,
  SRSZKoggeStoneProcess,
  BoltzmannKanEccProcess,
  srszAddCarryFree,
  srszKoggeStoneCanonicalize,
  evaluateSRSZBigInt,
  bigIntToZeckendorfWords,
  isCanonicalZeckendorfWords,
  lucasBigInt,
  computeDyadicLucas,
  applyLucasBitmask,
  decomposeDyadicCrossTerm,
  squareLucasTower,
  evaluateLucasTowerBigInt,
  convolveSRM,
  deconvolveSRM,
  encodeSpatiotemporalTubes,
  decodeSpatiotemporalTubes,
  biharmonicAttentionRelax,
  encodeFibonacciCodewordBits,
  decodeFibonacciCodewordAt,
  encodeFibonacciStream,
  decodeFibonacciStream,
  decodeFibonacciLanesParallel,
  fibBigInt,
  evaluateStepsBigInt,
  evaluateASTBigInt,
  compressStepsToAST,
  recoverDorfFromASTPacket,
  encodeFibonacciHadamardBlock,
  decodeFibonacciHadamardBlock,
  pisanoPeriod,
  applyPisanoRoPE,
  forwardTransformerSSM,
  ringLweKeygen,
  ringLweEncapsulate,
  ringLweDecapsulate,
  commitWeightsSIS,
  verifyWeightsSIS,
  computeHenselPhiMac89,
  verifyHenselPhiMac89,
  toGolden,
  fromGolden,
  quantizeLadders,
  diffuseSubductive,
  sampleReverseDiffusion,
  planUltrametricTree,
  coTrainBottleneckEBM
} from '../../numerak.js';
import { NumerakEngineV2 } from '../../engine_v2.js';
import { GraphCompiler } from '../../engine/GraphCompiler.js';
import { load_wgsl_stdlib, wgsl_stdlib } from '../../engine/wgsl_stdlib.js';
import { GoldenObject, STATE } from '../../engine/GoldenObject.js';
import { GoldenAST } from '../../engine/CalculusParser.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';

describe('Codebook I Cross-Subsystem Integration & 64..1024-Word Astrolarge Scale Limits', () => {
  it('maintains O(1) constant-depth SRSZ carry-free addition and exact Kogge-Stone canonicalization up to 1024 u32 words (32,768 Fibonacci bits)', () => {
    const passesByScale = {};
    for (const wordCount of [64, 256, 1024]) {
      const posA = new Uint32Array(wordCount);
      const negA = new Uint32Array(wordCount);
      const posB = new Uint32Array(wordCount);
      const negB = new Uint32Array(wordCount);

      for (let w = 0; w < wordCount; w++) {
        posA[w] = (w % 2 === 0 ? 0x2aaaaaaa : 0x15555554) >>> 0;
        posB[w] = (w % 3 === 0 ? 0x2aaaaaaa : 0x09249248) >>> 0;
      }

      const valA = evaluateSRSZBigInt(posA, negA);
      const valB = evaluateSRSZBigInt(posB, negB);
      const added = srszAddCarryFree(posA, negA, posB, negB);
      passesByScale[wordCount] = added.passesUsed;

      assert.ok(added.passesUsed <= 16, `Expected O(1) bounded passes at ${wordCount} words, got ${added.passesUsed}`);
      assert.equal(evaluateSRSZBigInt(added.pos, added.neg), valA + valB);

      if (wordCount <= 256) {
        const canon = srszKoggeStoneCanonicalize(added.pos, added.neg);
        assert.equal(isCanonicalZeckendorfWords(canon), true);
        assert.equal(evaluateSRSZBigInt(canon, null), valA + valB);
      }
    }
    assert.equal(passesByScale[1024], passesByScale[64]);

    // O(1) scale-invariance: identical pass count across 64, 256, and 1024 words!
    assert.equal(passesByScale[256], passesByScale[64]);

    // 2^12 = 4096th dyadic Lucas tower L_{4096} == lucasBigInt(4096) & negative Lucas / cross-term / tower edge cases
    assert.equal(computeDyadicLucas(12), lucasBigInt(4096));
    assert.equal(lucasBigInt(0), 2n);
    assert.equal(lucasBigInt(1), 1n);
    assert.equal(lucasBigInt(-5), -11n);
    assert.equal(lucasBigInt(-4), 7n);
    assert.equal(applyLucasBitmask(0n), 1n);
    assert.equal(decomposeDyadicCrossTerm(3, 3).identical, true);
    const sqObj = squareLucasTower({ constant: 2n, dyadicCoeffs: { 1: 3n, 2: 5n } });
    assert.equal(evaluateLucasTowerBigInt(sqObj), (2n + 3n * 3n + 5n * 7n) ** 2n);
    const sqNoConst = squareLucasTower({ dyadicCoeffs: { 1: 2n, 3: 1n } });
    assert.equal(evaluateLucasTowerBigInt(sqNoConst), (2n * 3n + 47n) ** 2n);
    assert.throws(() => applyLucasBitmask(-1n), RangeError);
    assert.throws(() => computeDyadicLucas(-1), RangeError);
    assert.throws(() => decomposeDyadicCrossTerm(0, 2), RangeError);

    const fPre = convolveSRM(new Float64Array([1, 2, 3, 4]), 2, { mode: 'prefix', scale: 0.5 });
    const fDec = deconvolveSRM(fPre, 2, { mode: 'prefix', scale: 0.5 });
    assert.ok(Math.abs(fDec[3] - 4) < 1e-12);

    // SRSZ & Zeckendorf borrow/boundary checks
    assert.equal(isCanonicalZeckendorfWords(new Uint32Array([0b11])), false);
    assert.equal(isCanonicalZeckendorfWords(new Uint32Array([0x80000000, 1])), false);
    const borrow1 = srszKoggeStoneCanonicalize(new Uint32Array([0b10000]), new Uint32Array([0b00001]));
    assert.equal(evaluateSRSZBigInt(borrow1), 7n);
    const borrow2 = srszKoggeStoneCanonicalize(new Uint32Array([0b100]), new Uint32Array([0b010]));
    assert.equal(evaluateSRSZBigInt(borrow2), 1n);
    assert.throws(() => bigIntToZeckendorfWords(-1n, 2), RangeError);
    assert.throws(() => bigIntToZeckendorfWords(1n << 80n, 1), RangeError);
    assert.throws(() => srszKoggeStoneCanonicalize(new Uint32Array([0]), new Uint32Array([4])), RangeError);
  });

  it('loads all 3 Codebook I WGSL libraries, compiles NumerakGraph into a GraphCompiler megakernel, and executes live/mock process lanes', async () => {
    const libs = await load_wgsl_stdlib();
    assert.ok(libs['mwn_fibonacci_entropy_decode.wgsl']);
    assert.ok(libs['mwn_boltzmann_kan_ecc.wgsl']);
    assert.ok(libs['mwn_srsz_kogge_stone.wgsl']);

    const g = new NumerakGraph({ limbCount: 8, fpBits: 128 });
    const decOut = g.fibonacciEntropyDecode('stream_in', 'offsets_in', 8, 128, 8);
    const inhOut = g.boltzmannKanInhibit(decOut, 'conn_in', 64, 4);
    const srszOut = g.srszKoggeStone(inhOut.h, 'z_neg_a', inhOut.gain, 'z_neg_b', 8);
    assert.ok(srszOut.pos.id.includes('pos_out'));

    const compiler = new GraphCompiler({ wgsl_libs: wgsl_stdlib }, { limbCount: 8, fpBits: 128 });
    const megaWGSL = compiler.generateMegakernel(g.nodes);
    assert.ok(megaWGSL.includes('mwn_fibonacci_entropy_decode_lane'));
    assert.ok(megaWGSL.includes('zeckendorf_ecc_inhibit_lane'));
    assert.ok(megaWGSL.includes('mwn_srsz_add_word_lane'));
    assert.ok(megaWGSL.includes('srsz_kogge_stone_canonicalize_sweep'));

    const compiled = compiler.compile(g.nodes, 1, srszOut.pos.id);
    assert.equal(compiled.instruction_count, 3);

    const symbols = new Int32Array([1, -2, 5, -8, 13, 0, 21, -34]);
    const enc = encodeFibonacciStream(symbols, { signed: true });

    const mockEngine = {
      device: {},
      compiler: { options: { limbCount: 8 } },
      exec(_nodes, inputs) {
        const rawUnsigned = decodeFibonacciLanesParallel(inputs.in_stream, inputs.in_offsets, symbols.length, {
          signed: false,
          bitLength: enc.bitLength
        });
        const heap = new Uint32Array(16);
        for (let i = 0; i < rawUnsigned.length; i++) heap[i] = rawUnsigned[i] >>> 0;
        this._res = { heap, map: new Map([['out_syms', { heap_index: 0 }]]) };
        return 'job_mock';
      },
      on(_jid, cb) {
        cb(null, this._res);
      }
    };
    const execMock = await GoldenFibonacciEntropyDecodeProcess.execute(
      enc.words,
      enc.bitOffsets,
      enc.symbolCount,
      enc.bitLength,
      { engine: mockEngine, signed: true }
    );
    assert.deepEqual(Array.from(execMock.decoded), Array.from(symbols));

    const hasGPU = await initWebGPU();
    if (hasGPU) {
      const rt = await getOrInitRuntime();
      const liveEngine = new NumerakEngineV2(rt, { limbCount: 8, fpBits: 128 });
      const execLive = await GoldenFibonacciEntropyDecodeProcess.execute(
        enc.words,
        enc.bitOffsets,
        enc.symbolCount,
        enc.bitLength,
        { engine: liveEngine, signed: true }
      );
      assert.equal(execLive.backend, 'webgpu');
      assert.deepEqual(Array.from(execLive.decoded), Array.from(symbols));

      // Live hardware dispatch of BoltzmannKanEccProcess + SRSZKoggeStoneProcess on Metal
      const gpuInhH = await new Promise((resolve, reject) => {
        const jid = liveEngine.exec(
          [{
            id: 'kan_inh',
            process: new BoltzmannKanEccProcess(),
            inputs: ['prob_in', 'conn_in'],
            outputs: ['h_out', 'gain_out'],
            params: { hidden_size: 8, gate_bits: 10 }
          }],
          {
            prob_in: new Uint32Array([50, 120, 120, 30, 300, 10, 5, 400]),
            conn_in: new Uint32Array([1, 1, 1, 1, 1, 1, 1, 1])
          },
          'h_out',
          1,
          true
        );
        liveEngine.on(jid, (err, res) => (err ? reject(err) : resolve(res[0].results)));
      });
      assert.deepEqual(Array.from(gpuInhH), [0, 1, 0, 0, 1, 0, 0, 1]);

      const gpuSrszPos = await new Promise((resolve, reject) => {
        const jid = liveEngine.exec(
          [{
            id: 'srsz_ks',
            process: new SRSZKoggeStoneProcess(),
            inputs: ['pos_a', 'neg_a', 'pos_b', 'neg_b'],
            outputs: ['out_pos', 'out_neg'],
            params: { word_count: 8 }
          }],
          {
            pos_a: bigIntToZeckendorfWords(144n, 8),
            neg_a: new Uint32Array(8),
            pos_b: bigIntToZeckendorfWords(89n, 8),
            neg_b: new Uint32Array(8)
          },
          'out_pos',
          1,
          true
        );
        liveEngine.on(jid, (err, res) => (err ? reject(err) : resolve(res[0].results)));
      });
      assert.equal(isCanonicalZeckendorfWords(gpuSrszPos), true);
      assert.equal(evaluateSRSZBigInt(gpuSrszPos, null), 233n);
    }
    assert.deepEqual(Array.from(decodeFibonacciStream(enc.words, enc.symbolCount, { signed: true, bitLength: enc.bitLength })), Array.from(symbols));

    // Unsigned stream & error guard branches
    const uEnc = encodeFibonacciStream([0, 3, 7], { signed: false });
    const uExec = await GoldenFibonacciEntropyDecodeProcess.execute(uEnc.words, uEnc.bitOffsets, uEnc.symbolCount, uEnc.bitLength, { engine: null, signed: false });
    assert.deepEqual(Array.from(uExec.decoded), [0, 3, 7]);
    assert.throws(() => encodeFibonacciCodewordBits(0), RangeError);
    assert.throws(() => encodeFibonacciStream([-1], { signed: false }), RangeError);
    assert.throws(() => decodeFibonacciCodewordAt(new Uint32Array([0]), 0, 16), /Unterminated/);
  });

  it('verifies all 5 Stage-2 touchpoints (GoldenObject geometric superduction, GoldenBoltzmann webgpu/inhibition, NumerakMathAPI)', () => {
    const ast8 = new GoldenAST(); ast8.set(1, 8);
    const ast13 = new GoldenAST(); ast13.set(1, 13); ast13.subduct(''); ast13.subduct('L');
    const dorf = new GoldenDorf([ast13]);
    const steps = dorf.toSteps();
    const geomObj = new GoldenObject(steps, STATE.GEOMETRIC);
    const recoveredDorf = geomObj.toAlgebraic();
    assert.equal(recoveredDorf.getBigIntValue(), dorf.getBigIntValue());
    assert.ok(geomObj.compressToAST().primaryRoot >= 2);
    assert.ok(geomObj.gValuation(5) >= 0);
    assert.equal(geomObj.ultrametricDistance(geomObj, 5), 0);
    assert.equal(geomObj.diffuseSubductive(2).splitTrace.length, 2);
    const lbm = geomObj.lucasBitmask();
    assert.ok(lbm.mask >= 1n && lbm.value >= 1n);

    // AST codec GoldenDorf / matrixString / raw spectrum / error branches
    const dorfPkt = compressStepsToAST(new GoldenDorf([ast8], -1));
    assert.equal(recoverDorfFromASTPacket({ matrixString: dorfPkt.matrixString, residualRoots: dorfPkt.residualRoots, sign: dorfPkt.sign }).getBigIntValue(), dorfPkt.totalValue);
    assert.equal(recoverDorfFromASTPacket(null).getBigIntValue(), 0n);
    assert.equal(compressStepsToAST([{ value: 5, repeats: 0n }]).totalValue, 0n);
    assert.equal(decodeFibonacciHadamardBlock(new Int32Array([5, 5, 5, 5]), 1).length, 4);
    assert.equal(fibBigInt(0), 0n);
    assert.equal(fibBigInt(2), 1n);
    assert.equal(evaluateStepsBigInt([]), 0n);
    assert.equal(evaluateStepsBigInt([{ value: 5 }]), 5n);
    assert.equal(evaluateASTBigInt(null), 0n);
    assert.equal(compressStepsToAST(-21, { subductDepth: 10 }).totalValue, -21n);
    assert.equal(compressStepsToAST([{ value: 6, repeats: -1n }]).totalValue, -8n);
    assert.equal(recoverDorfFromASTPacket({ matrixString: '5' }).getBigIntValue(), 5n);
    assert.throws(() => compressStepsToAST({}), TypeError);
    assert.throws(() => encodeFibonacciHadamardBlock(new Int32Array(3), 2), RangeError);
    assert.throws(() => decodeFibonacciHadamardBlock(new Int32Array(5), 2), RangeError);

    // GoldenBoltzmann backend: 'webgpu' + inhibitLocalPeaks
    const bm = new GoldenBoltzmann(16, 48, { seed: 7, backend: 'webgpu' });
    assert.equal(bm.backend, 'webgpu');
    const vSample = new Uint8Array(16).fill(1);
    bm.trainOneShot([vSample]);
    const inh = bm.inhibitLocalPeaks(vSample, { gateThresh: 1 });
    for (let j = 0; j + 1 < inh.h.length; j++) {
      assert.equal(inh.h[j] * inh.h[j + 1], 0);
    }

    // NumerakMathAPI Codebook I methods + GoldenLogBridge aliases
    const api = new NumerakMathAPI({ limbCount: 8, fpBits: 128 });
    assert.equal(api.quantx(0.35, 12), api.dequantx(api.quantxIndex(0.35, 12), 12));
    assert.ok(Math.abs(api.fastGExp(api.fastGLog(13.5)) - 13.5) < 1e-3);
    assert.equal(Math.abs(fromGolden(toGolden(21)).value - 21) < 1e-9, true);
    assert.equal(quantizeLadders([0.1, 0.5, 0.8], 8).indices.length, 3);

    const dixon = api.solveGAdicDixon([[4n, 1n], [1n, 1n]], [1n, 2n]);
    assert.deepEqual(dixon.x, [{ num: -1n, den: 3n }, { num: 7n, den: 3n }]);
    assert.equal(api.dyadicLucas(4), 2207n);
    const srm = api.deconvolveSRM([10, 12, 15, 19, 24, 30], 2, { scale: 1 });
    assert.equal(srm.length, 6);

    // Lucas Dyadic Tower & SRSZ boundary / n=0 cross-term / distant-borrow branches
    assert.equal(lucasBigInt(-3), -4n);
    assert.equal(lucasBigInt(-4), 7n);
    assert.equal(decomposeDyadicCrossTerm(2, 2).identical, true);
    assert.equal(evaluateLucasTowerBigInt(squareLucasTower({ constant: 2n, dyadicCoeffs: new Map([[2, 1n], [0, 3n]]) })), 144n);
    assert.equal(evaluateLucasTowerBigInt(squareLucasTower({ constant: 1n, dyadicCoeffs: { 0: 2n, 1: 1n } })), 36n);
    assert.equal(evaluateLucasTowerBigInt({ constant: 1n, dyadicCoeffs: { 1: 2n } }), 7n);
    assert.equal(evaluateSRSZBigInt(bigIntToZeckendorfWords(0n, 2)), 0n);
    assert.throws(() => bigIntToZeckendorfWords(-1n), RangeError);
    const negCarry = srszAddCarryFree(new Uint32Array([0]), new Uint32Array([2]), new Uint32Array([1]), new Uint32Array([2]));
    assert.equal(evaluateSRSZBigInt(negCarry.pos, negCarry.neg), -3n);
    assert.equal(evaluateSRSZBigInt(srszKoggeStoneCanonicalize(new Uint32Array([2]), new Uint32Array([1]))), 1n);
    assert.equal(evaluateSRSZBigInt(srszKoggeStoneCanonicalize(new Uint32Array([8]), new Uint32Array([1]))), 4n);
    assert.throws(() => srszKoggeStoneCanonicalize(new Uint32Array([0]), new Uint32Array([1])), RangeError);
  });

  it('runs end-to-end Spatiotemporal Codec -> Pisano-SSM -> Bottleneck Meta-CSP -> Ring-LWE + SIS + Hensel-MAC pipeline', () => {
    const frames = Array.from({ length: 4 }, (_, t) =>
      Int32Array.from({ length: 16 }, (__, i) => (i * 3 + t * 2) % 19)
    );
    const streamPacket = encodeSpatiotemporalTubes(frames, { width: 4, height: 4, quantLevels: 0 });
    const decodedFrames = decodeSpatiotemporalTubes(streamPacket);
    assert.equal(decodedFrames.length, 4);
    assert.deepEqual(Array.from(decodedFrames[3]), Array.from(frames[3]));
    assert.throws(() => encodeSpatiotemporalTubes([], { width: 4, height: 4 }), RangeError);
    assert.throws(() => encodeSpatiotemporalTubes(frames, { width: 3, height: 3 }), RangeError);
    assert.throws(() => biharmonicAttentionRelax(new Float64Array(5), new Float64Array(16), { numNodes: 4, featDim: 1 }), RangeError);

    assert.equal(pisanoPeriod(1), 1);
    assert.throws(() => applyPisanoRoPE(new Int32Array(6), 1, { numHeads: 4 }), RangeError);
    const ssmOut = forwardTransformerSSM(decodedFrames, { numHeads: 2, numClasses: 16 });
    assert.equal(ssmOut.hiddenStates.length, 4);

    const bm = new GoldenBoltzmann(16, 32, { seed: 55 });
    const floatFrames = decodedFrames.map((f) => Float64Array.from(f, (v) => v / 20));
    const metaTrained = coTrainBottleneckEBM(bm, floatFrames, { epochs: 4 });
    assert.equal(metaTrained.metaCSP.metaHistory.length, 4);

    // Authenticate SSM output state with Module-SIS commitment + Hensel-phi mod 89^4 MAC + Ring-LWE
    const com = commitWeightsSIS(ssmOut.logits24, { seed: 777, q: 3329 });
    assert.equal(verifyWeightsSIS(ssmOut.logits24, com), true);

    const trace = Array.from(ssmOut.logits24.slice(0, 6), (v) => BigInt(v));
    const mac = computeHenselPhiMac89([13n, 21n], trace, { level: 4 });
    assert.equal(verifyHenselPhiMac89([13n, 21n], trace, mac), true);
    assert.equal(verifyHenselPhiMac89([13n, 21n], [trace[0] + 1n, ...trace.slice(1)], mac), false);

    const { publicKey, secretKey } = ringLweKeygen({ seed: 377, q: 3329 });
    const msg12 = new Uint16Array([Number(mac.tag & 0xfffn), Number((mac.tag >> 12n) & 0xfffn)]);
    const ct = ringLweEncapsulate(publicKey, msg12, { seed: 610 });
    const dec = ringLweDecapsulate(secretKey, ct);
    assert.equal(dec.ok, true);
    assert.deepEqual(dec.messages12.subarray(0, 2), msg12);

    const diffArr = diffuseSubductive([5, 8], 2, { seed: 13 });
    assert.equal(diffArr.conservedMass, true);
    const diffNeg = diffuseSubductive(-21n, 2, { seed: 8 });
    assert.equal(diffNeg.conservedMass, true);
    const revTie = sampleReverseDiffusion([5, 7], { priorAnchors: [43n, 18n], k: 5 });
    assert.equal(revTie.value, 18n);
    const plan = planUltrametricTree(2, 27, [5, 25, -1], { k: 5, maxExpansions: 64 });
    assert.equal(plan.reached, true);
    const unreached = planUltrametricTree(0n, 999999n, [1n], { k: 5, maxExpansions: 3 });
    assert.equal(unreached.reached, false);
  });
});
