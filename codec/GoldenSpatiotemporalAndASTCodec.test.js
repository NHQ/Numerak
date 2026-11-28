import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GoldenAST } from '../engine/CalculusParser.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';
import {
  evaluateASTBigInt,
  superductAST,
  compressStepsToAST,
  recoverDorfFromASTPacket,
  recoverStepsFromASTPacket,
  encodeFibonacciHadamardBlock,
  decodeFibonacciHadamardBlock
} from './GoldenRecursiveASTCodec.js';
import {
  zigzagEncode,
  zigzagDecode,
  encodeFibonacciStream,
  findSyncBoundaries,
  decodeFibonacciStream,
  decodeFibonacciLanesParallel
} from './GoldenFibonacciEntropy.js';
import {
  encodeSpatiotemporalTubes,
  decodeSpatiotemporalTubes,
  biharmonicAttentionRelax
} from './GoldenSpatiotemporalStreamCodec.js';
import { GoldenFibonacciEntropyDecodeProcess } from '../engine/processes/GoldenFibonacciEntropyDecodeProcess.js';

describe('GoldenRecursiveASTCodec, GoldenFibonacciEntropy & GoldenSpatiotemporalStreamCodec', () => {
  it('superducts expanded GoldenASTs and losslessly round-trips arbitrary geometric step waveforms', () => {
    const ast = new GoldenAST();
    ast.set(1, 14);
    ast.subduct('');
    ast.subduct('L');
    ast.subduct('R');
    const beforeVal = evaluateASTBigInt(ast);
    assert.ok(ast.getMaxDepth() >= 2);

    const collapsed = superductAST(ast, { targetMaxDepth: 0 });
    assert.equal(collapsed.getMaxDepth(), 0);
    assert.equal(evaluateASTBigInt(collapsed), beforeVal);

    // Arbitrary non-factorable composite geometric RLE step waveform
    const steps = [
      { value: 12, repeats: 5n },
      { value: 9, repeats: 3n },
      { value: 4, repeats: 7n }
    ];
    const packet = compressStepsToAST(steps, { subductDepth: 2 });
    const recoveredDorf = recoverDorfFromASTPacket(packet);
    const expectedBig = 5n * 144n + 3n * 34n + 7n * 3n;
    assert.equal(packet.totalValue, expectedBig);
    assert.equal(recoveredDorf.getBigIntValue(), expectedBig);
    assert.ok(recoverStepsFromASTPacket(packet).length > 0);

    // Negative BigInt and zero packets
    const negPkt = compressStepsToAST(-987654321n);
    assert.equal(recoverDorfFromASTPacket(negPkt).getBigIntValue(), -987654321n);
    const zeroPkt = compressStepsToAST(0n);
    assert.equal(recoverDorfFromASTPacket(zeroPkt).getBigIntValue(), 0n);
  });

  it('round-trips multi-level order-k Fibonacci-Hadamard blocks exactly in integer arithmetic', () => {
    const signal = new Int32Array([13, -8, 21, 0, -34, 55, 3, -5, 8, 1, -2, 144, -89, 2, 7, -11]);
    for (const k of [1, 2, 3, 4]) {
      const enc = encodeFibonacciHadamardBlock(signal, k);
      const dec = decodeFibonacciHadamardBlock(enc, k);
      assert.deepEqual(dec, signal);
    }
    assert.throws(() => encodeFibonacciHadamardBlock(new Int32Array(6), 2), RangeError);
  });

  it('encodes and decodes canonical Fibonacci 11-sync streams across 32-bit word boundaries and parallel lanes', async () => {
    for (let v = -200; v <= 200; v++) {
      assert.equal(zigzagDecode(zigzagEncode(v)), v);
    }
    // Construct 128 varied values forcing '11' sync pairs across bit 31 / bit 0 word boundaries
    const values = Int32Array.from({ length: 128 }, (_, i) => ((i * 37) % 512) - 200);
    const packed = encodeFibonacciStream(values, { signed: true });
    const sync = findSyncBoundaries(packed.words, packed.bitLength);
    assert.deepEqual(sync.startOffsets, packed.bitOffsets);

    const seq = decodeFibonacciStream(packed.words, packed.symbolCount, { signed: true, bitLength: packed.bitLength });
    const par = decodeFibonacciLanesParallel(packed.words, packed.bitOffsets, packed.symbolCount, {
      signed: true,
      bitLength: packed.bitLength
    });
    assert.deepEqual(seq, values);
    assert.deepEqual(par, values);

    // Verify GoldenFibonacciEntropyDecodeProcess WGSL generation & execute() reference parity
    const proc = new GoldenFibonacciEntropyDecodeProcess();
    assert.equal(proc.is_intra_op_parallel, true);
    const resSpec = proc.getResources({ limbCount: 8, symbol_count: 128, stream_words: packed.words.length });
    assert.deepEqual(resSpec.libs, ['mwn_fibonacci_entropy_decode.wgsl']);
    const fakeMap = new Map([
      ['packed_stream', '0u'],
      ['bit_offsets', '64u'],
      ['decoded_out', '192u'],
      ['symbol_count', '128u'],
      ['max_bits', `${packed.bitLength}u`]
    ]);
    const wgsl = proc.getExecutionWGSL(fakeMap);
    assert.ok(wgsl.includes('mwn_fibonacci_entropy_decode_lane'));

    const execOut = await GoldenFibonacciEntropyDecodeProcess.execute(
      packed.words,
      packed.bitOffsets,
      packed.symbolCount,
      packed.bitLength,
      { signed: true }
    );
    assert.deepEqual(execOut.decoded, values);
  });

  it('round-trips causal spatiotemporal epipolar tubes (lossless & harmonic quantx) and relaxes biharmonic fields', () => {
    const W = 6;
    const H = 4;
    const T = 5;
    const frames = Array.from({ length: T }, (_, t) =>
      Int32Array.from({ length: W * H }, (__, idx) => 100 + idx * 3 + t * 7 + ((t * idx) % 5))
    );
    const pkt = encodeSpatiotemporalTubes(frames, { width: W, height: H, quantLevels: 0 });
    const rec = decodeSpatiotemporalTubes(pkt);
    for (let t = 0; t < T; t++) {
      assert.deepEqual(rec[t], frames[t]);
    }

    // Lossy harmonic quantx epipolar mode
    const normFrames = Array.from({ length: T }, (_, t) =>
      Float64Array.from({ length: W * H }, (__, idx) => ((idx + t) % (W * H)) / (W * H + 2))
    );
    const qPkt = encodeSpatiotemporalTubes(normFrames, { width: W, height: H, quantLevels: 32 });
    const qRec = decodeSpatiotemporalTubes(qPkt);
    assert.equal(qRec.length, T);
    assert.ok(qRec[0][0] > 0 && qRec[0][0] <= 1);

    // Biharmonic (Attn - I)^2 X smoothing reduces oscillatory Dirichlet energy while preserving DC
    const N = 8;
    const Attn = new Float64Array(N * N);
    for (let i = 0; i < N; i++) {
      Attn[i * N + ((i - 1 + N) % N)] = 0.25;
      Attn[i * N + i] = 0.5;
      Attn[i * N + ((i + 1) % N)] = 0.25;
    }
    const noisy = Float64Array.from({ length: N }, (_, i) => 2.0 + (i % 2 === 0 ? 0.5 : -0.5));
    const relaxed = biharmonicAttentionRelax(noisy, Attn, { numNodes: N, featDim: 1, alpha: 0.2, steps: 4, applyGExp: true });
    assert.ok(relaxed.finalBiharmonicEnergy < relaxed.initialBiharmonicEnergy * 0.25);
    const meanAfter = relaxed.relaxed.reduce((a, b) => a + b, 0) / N;
    assert.ok(Math.abs(meanAfter - 2.0) < 1e-12);
    assert.equal(relaxed.projected.length, N);
  });
});
    
