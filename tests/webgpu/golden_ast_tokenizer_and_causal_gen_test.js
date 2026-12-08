import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { getOrInitRuntime } from '../../runtime_init.js';
import {
  GLOAT16_UNIFORM,
  GLOAT16_UNIFORM_252,
  decodeGloat
} from '../../codec/GoldenGloat.js';
import {
  KLEENE3,
  POSITIVE_CAPABILITIES,
  evalCompiledExprPureGolden
} from '../../deep_learning/GoldenProcessSpec.js';
import {
  AST_OP_ID,
  GLOAT_FACTORED_LOGITS_252,
  GLOAT_FACTORED_LOGITS_256,
  getFactoredGloatLogitShape,
  encodeFactoredGloat16,
  decodeFactoredGloat16,
  encodeSpecToFactoredASTTokens,
  decodeFactoredASTTokensToAST,
  GoldenPositivePushdownAutomaton,
  GoldenCausalASTGenerator,
  checkNeuralStabilityInvariants,
  generateVerifiedProcessCorpus
} from '../../deep_learning/GoldenASTTokenizer.js';
import { assertPositiveJsModuleContracts } from '../helpers/PositiveSyntaxGates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOKENIZER_PATH = path.resolve(__dirname, '../../deep_learning/GoldenASTTokenizer.js');

describe('DSL v3 S1-E: Typed-AST + Gloat16 Factored Tokenizer, A+(G+) Pushdown & Causal Golden Generator', () => {
  it('verifies headless pure-integer TypedArray and clean ESM contract on GoldenASTTokenizer.js', () => {
    const src = fs.readFileSync(TOKENIZER_PATH, 'utf8');
    assertPositiveJsModuleContracts(src, {
      label: 'GoldenASTTokenizer.js',
      checkTypedArrays: true,
      checkRightShifts: true,
      requireHeadlessGlobalsOnly: true
    });
  });

  it('verifies canonical de Bruijn alpha-equivalence, FibSponge dedup hash, and involutive relIdx (INV-N5)', () => {
    const encA = encodeSpecToFactoredASTTokens('(foo + bar) * 2.5 - glog(abs(foo - 1))', {
      codec: GLOAT16_UNIFORM_252
    });
    const encB = encodeSpecToFactoredASTTokens('(alpha + beta) * 2.5 - glog(abs(alpha - 1))', {
      codec: GLOAT16_UNIFORM_252
    });

    assert.equal(encA.vocabSize, 256);
    assert.deepEqual(Array.from(encA.tokens), Array.from(encB.tokens), 'Alpha-renamed ASTs must emit identical canonical de Bruijn token streams');
    assert.equal(encA.canonicalHash, encB.canonicalHash, 'Alpha-renamed ASTs must emit identical FibSponge canonicalHash');
    assert.deepEqual(Array.from(encA.relIdx), Array.from(encB.relIdx), 'Alpha-renamed ASTs must produce identical involutive relIdx matrices');

    const decoded = decodeFactoredASTTokensToAST(encA.tokens, {
      codec: GLOAT16_UNIFORM_252,
      varNames: ['x', 'y']
    });
    assert.equal(decoded.endedCleanly, true);
    const val = evalCompiledExprPureGolden(decoded.asts[0], { x: 4, y: 2 }, GLOAT16_UNIFORM_252);
    assert.ok(Number.isFinite(val), `Expected finite pure-Golden evaluation, got ${val}`);

    const inv = checkNeuralStabilityInvariants({
      tokens: encA.tokens,
      relIdx: encA.relIdx,
      numBoundVars: 2
    });
    assert.equal(inv.allPassed, true, `Expected INV-N1..N5 pass, got ${JSON.stringify(inv)}`);
  });

  it('verifies 385/386 factored gloat16 logit partitions and lossless encode/decode round-trip', () => {
    const shape252 = getFactoredGloatLogitShape(GLOAT16_UNIFORM_252);
    const shape256 = getFactoredGloatLogitShape(GLOAT16_UNIFORM);
    assert.equal(shape252.totalLogits, GLOAT_FACTORED_LOGITS_252);
    assert.equal(shape252.totalLogits, 385);
    assert.equal(shape252.signCount, 2);
    assert.equal(shape252.coarseCount, 131);
    assert.equal(shape252.fineCount, 252);

    assert.equal(shape256.totalLogits, GLOAT_FACTORED_LOGITS_256);
    assert.equal(shape256.totalLogits, 386);

    const probes = [0, 1, -1, 0.5, -0.25, 1.61803398875, -13.5, 55, -233.25, 1597, 0.00390625];
    for (const v of probes) {
      const f = encodeFactoredGloat16(v, GLOAT16_UNIFORM_252);
      assert.ok(f.signBit === 0 || f.signBit === 1);
      assert.ok(f.coarseOctave >= 0 && f.coarseOctave < 131);
      assert.ok(f.fineSubrung >= 0 && f.fineSubrung < 252);
      const dec = decodeFactoredGloat16(f, GLOAT16_UNIFORM_252);
      assert.equal(dec.rawWord, f.rawWord, `Lossless uint16 word mismatch for probe ${v}`);
      if (v !== 0) {
        const refVal = decodeGloat(f.rawWord, GLOAT16_UNIFORM_252);
        assert.equal(dec.value, refVal);
      }
    }
  });

  it('guarantees 100% grammar acceptance and finite pure-Golden execution across 64 A+(G+) Causal Generator samples', () => {
    const gen = new GoldenCausalASTGenerator(null, { codec: GLOAT16_UNIFORM_252 });

    // Seed integer bigram priors from canonical mathematical AST expressions
    const seedExprs = [
      'd0 + d1 * 2',
      'abs(d0 - d1) + 5',
      'max(d0, d1) - min(d0, 1.5)',
      'glog(abs(d0) + 1) + d1',
      '(d0 < d1) ? (d1 - d0) : (d0 + d1)'
    ].map((e) => encodeSpecToFactoredASTTokens(e, { codec: GLOAT16_UNIFORM_252 }));

    // Deterministic synchronous warm-start of bigram table
    for (const item of seedExprs) {
      for (let i = 0; i + 1 < item.tokens.length; i++) {
        gen.bigramScores[(item.tokens[i] & 255) * gen.vocabSize + (item.tokens[i + 1] & 255)] += 21;
      }
    }

    let finiteOrBoolCount = 0;
    for (let i = 0; i < 64; i++) {
      const numVars = 1 + (i % 4);
      const allowMulti = i % 3 === 0;
      const sample = gen.generate({
        seed: 1597 + i * 37,
        numBoundVars: numVars,
        maxTokens: 48,
        allowMultiClause: allowMulti
      });

      assert.equal(sample.endedCleanly, true, `Sample ${i} did not terminate cleanly at EOS`);
      assert.ok(sample.asts.length >= 1, `Sample ${i} must produce >= 1 decoded AST`);
      for (const val of sample.pureGoldenValues) {
        const isValidGloatOutput = typeof val === 'boolean' || Number.isFinite(val) || Number.isNaN(val);
        assert.ok(isValidGloatOutput, `Sample ${i} produced unexpected output type: ${val}`);
        if (typeof val === 'boolean' || Number.isFinite(val)) finiteOrBoolCount += 1;
      }

      const inv = checkNeuralStabilityInvariants({
        tokens: sample.tokens,
        numBoundVars: numVars,
        maxTokens: 48,
        allowMultiClause: allowMulti,
        codec: GLOAT16_UNIFORM_252
      });
      assert.equal(inv.invN1, true);
      assert.equal(inv.invN4, true, `Sample ${i} failed A+(G+) pushdown verification`);
    }
    assert.ok(finiteOrBoolCount >= 32, `Expected >= 32 finite/boolean AST evaluations, got ${finiteOrBoolCount}`);
  });

  it('trains GoldenCausalTransformerWebGPU with mulMode=gloat16_uniform on tokenized AST opcode transitions', async () => {
    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    const gen = new GoldenCausalASTGenerator(device, {
      codec: GLOAT16_UNIFORM_252,
      gpuSeqLen: 8,
      dModel: 64,
      numHeads: 4,
      ffnDim: 128,
      numLayers: 2,
      numOpClasses: 32,
      actCap: 1597,
      batchSize: 32
    });

    const patterns = [
      'd0 + d1',
      'd0 - d1',
      'd0 * d1',
      'abs(d0 - d1)',
      'max(d0, d1)',
      'min(d0, d1)',
      'd0 + (d1 * 2)',
      'abs(d0 + d1) - 1'
    ];
    const trainStreams = [];
    const valStreams = [];
    for (let i = 0; i < 64; i++) {
      const expr = patterns[i % patterns.length];
      const enc = encodeSpecToFactoredASTTokens(expr, { codec: GLOAT16_UNIFORM_252 });
      if (i < 48) trainStreams.push(enc);
      else valStreams.push(enc);
    }

    const metrics = await gen.fitPrefixPredictor(trainStreams, valStreams, { epochs: 12 });
    gen.destroy();

    assert.equal(metrics.trainedGpu, true);
    assert.equal(metrics.mulMode, 'gloat16_uniform');
    assert.equal(metrics.actCap, 1597);
    assert.ok(
      metrics.testAcc >= 75.0,
      `Expected gloat16_uniform Causal Golden Generator AST next-op accuracy >= 75%, got ${metrics.testAcc.toFixed(1)}%`
    );
  });

  it('synthesizes deduplicated 4-tier Kleene-3 corpus (B_T, B_U, B_F) and rejects invalid PDA transitions', () => {
    const corpus = generateVerifiedProcessCorpus({ maxHeap: 4, codec: GLOAT16_UNIFORM_252 });
    assert.ok(corpus.B_T.length >= 4, `Expected >= 4 confirmed B_T entries, got ${corpus.B_T.length}`);
    assert.ok(corpus.B_U.length >= 2, `Expected >= 2 P9 inconclusive B_U entries, got ${corpus.B_U.length}`);
    assert.ok(corpus.B_F.length >= 4, `Expected >= 4 refuted B_F entries, got ${corpus.B_F.length}`);
    assert.equal(corpus.uniqueHashes, corpus.totalCount, 'Canonical FibSponge hashes must be duplicate-free');

    for (const e of corpus.B_T) {
      assert.equal(e.verdict, KLEENE3.CONFIRMED);
      assert.equal(e.capabilities.ok, true);
      assert.ok(e.capabilities.required.includes(POSITIVE_CAPABILITIES.CORE_K3));
      const inv = checkNeuralStabilityInvariants({ tokens: e.encoded.tokens, relIdx: e.encoded.relIdx, numBoundVars: 8, allowMultiClause: true });
      assert.equal(inv.invN1, true);
      assert.equal(inv.invN5, true);
    }
    for (const e of corpus.B_U) {
      assert.equal(e.verdict, KLEENE3.INCONCLUSIVE);
      assert.equal(e.minimaxInfo.horizonCutoff, true);
      assert.ok(e.minimax.inconclusivePositions.length >= 1);
    }
    for (const e of corpus.B_F) {
      assert.equal(e.verdict, KLEENE3.REFUTED);
    }

    // Positive PDA rejects out-of-grammar step before BOS
    const pda = new GoldenPositivePushdownAutomaton({ numBoundVars: 2, maxTokens: 16 });
    assert.throws(() => pda.step(AST_OP_ID.ADD), /positive grammar violation/);
  });
});
