/**
 * GoldenASTTokenizer.js — DSL v3 Stage-1 Typed-AST + Gloat16 Factored Tokenizer,
 * Positive LL(1) A+(G+) Pushdown Automaton, Self-Generating Verified Kleene-3 Corpus,
 * and Autoregressive Causal Golden Generator (INV-N1..N5).
 */

import {
  GLOAT_GLOG_SUB,
  GLOAT16_UNIFORM_252,
  GLOAT16_UNIFORM,
  encodeGloat,
  decodeGloat
} from '../codec/GoldenGloat.js';
import {
  compileExpression,
  parseGoldenProcessDSL,
  evalCompiledExprPureGolden,
  evaluateVerificationOracle,
  solveProcessExactBruteForce,
  solveGameMinimaxExact,
  validateSpecPositiveCapabilities,
  KLEENE3
} from './GoldenProcessSpec.js';
import {
  CAUSAL_MAX_VOCAB_POSITIVE,
  CAUSAL_MAX_SEQ_POSITIVE,
  GoldenCausalTransformerWebGPU
} from './GoldenCausalTransformerWebGPU.js';
import {
  CASSINI_ROTOR_R_LCM_PERIOD,
  cassiniRotorRStep
} from './GoldenPisanoTransformerSSM.js';

// =============================================================================
// 1. Canonical AST + Factored Gloat16 Token Vocabulary (<= 256 Positive Subspaces)
// =============================================================================

export const AST_OP_VOCAB = Object.freeze([
  'PAD',        // 0
  'BOS',        // 1
  'EOS',        // 2
  'SPEC',       // 3
  'GLOAT',      // 4  arity: 1 factored gloat16 literal (sign, oct, fine_hi, fine_lo)
  'VAR',        // 5  arity: 1 canonical de Bruijn binder slot [32..63]
  'CONST_PHI',  // 6  arity: 0
  'BOOL',       // 7  arity: 0 (true sentinel)
  'NEG',        // 8  arity: 1
  'NOT',        // 9  arity: 1
  'ABS',        // 10 arity: 1
  'GLOG',       // 11 arity: 1
  'GEXP',       // 12 arity: 1
  'SOFTPLUS',   // 13 arity: 1
  'SINH',       // 14 arity: 1
  'SIN',        // 15 arity: 1
  'ADD',        // 16 arity: 2
  'SUB',        // 17 arity: 2
  'MUL',        // 18 arity: 2
  'DIV',        // 19 arity: 2
  'MOD',        // 20 arity: 2
  'POW',        // 21 arity: 2
  'MIN',        // 22 arity: 2
  'MAX',        // 23 arity: 2
  'EQ',         // 24 arity: 2
  'NEQ',        // 25 arity: 2
  'LT',         // 26 arity: 2
  'LE',         // 27 arity: 2
  'AND',        // 28 arity: 2
  'OR',         // 29 arity: 2
  'TERNARY',    // 30 arity: 3
  'CLAUSE_OBJ'  // 31 clause separator
]);

export const AST_OP_ID = Object.freeze(
  AST_OP_VOCAB.reduce((acc, name, idx) => {
    acc[name] = idx;
    return acc;
  }, {})
);

export const AST_OP_ARITY = Object.freeze({
  [AST_OP_ID.PAD]: 0,
  [AST_OP_ID.BOS]: 0,
  [AST_OP_ID.EOS]: 0,
  [AST_OP_ID.SPEC]: 0,
  [AST_OP_ID.GLOAT]: 0,      // pushes factored gloat tuple rather than sub-exprs
  [AST_OP_ID.VAR]: 0,        // pushes de Bruijn binder slot rather than sub-exprs
  [AST_OP_ID.CONST_PHI]: 0,
  [AST_OP_ID.BOOL]: 0,
  [AST_OP_ID.NEG]: 1,
  [AST_OP_ID.NOT]: 1,
  [AST_OP_ID.ABS]: 1,
  [AST_OP_ID.GLOG]: 1,
  [AST_OP_ID.GEXP]: 1,
  [AST_OP_ID.SOFTPLUS]: 1,
  [AST_OP_ID.SINH]: 1,
  [AST_OP_ID.SIN]: 1,
  [AST_OP_ID.ADD]: 2,
  [AST_OP_ID.SUB]: 2,
  [AST_OP_ID.MUL]: 2,
  [AST_OP_ID.DIV]: 2,
  [AST_OP_ID.MOD]: 2,
  [AST_OP_ID.POW]: 2,
  [AST_OP_ID.MIN]: 2,
  [AST_OP_ID.MAX]: 2,
  [AST_OP_ID.EQ]: 2,
  [AST_OP_ID.NEQ]: 2,
  [AST_OP_ID.LT]: 2,
  [AST_OP_ID.LE]: 2,
  [AST_OP_ID.AND]: 2,
  [AST_OP_ID.OR]: 2,
  [AST_OP_ID.TERNARY]: 3,
  [AST_OP_ID.CLAUSE_OBJ]: 0
});

// Positive byte token bands inside [0 .. 255]
export const TOKEN_BANDS = Object.freeze({
  OP_START: 0,           // 0..31    (32 AST opcodes)
  OP_COUNT: 32,
  VAR_START: 32,         // 32..63   (32 canonical de Bruijn binder indices)
  VAR_COUNT: 32,
  GLOAT_SIGN_START: 64,  // 64..65   (2 signs: + / -)
  GLOAT_SIGN_COUNT: 2,
  GLOAT_OCT_START: 66,   // 66..196  (131 coarse octaves k in [0..130])
  GLOAT_OCT_COUNT: 131,
  GLOAT_FINE_HI_START: 197, // 197..208 (12 coarse fine-subrung groups: fine = hi * 22 + lo for sub252..sub256)
  GLOAT_FINE_HI_COUNT: 12,
  GLOAT_FINE_LO_START: 209, // 209..230 (22 fine offsets 0..21)
  GLOAT_FINE_LO_COUNT: 22
});

export const GLOAT_COARSE_OCTAVES = 131; // floor(32767 / 252) + 1 = 131
export const GLOAT_FACTORED_LOGITS_252 = 2 + GLOAT_COARSE_OCTAVES + GLOAT_GLOG_SUB; // 385
export const GLOAT_FACTORED_LOGITS_256 = 2 + GLOAT_COARSE_OCTAVES + 253; // 386

// RelIdx 16-bucket AST & Constraint Adjacency Bridge (involutive edge duals)
export const AST_REL_BUCKET = Object.freeze({
  SELF: 0,
  PARENT_TO_CHILD: 1,
  CHILD_TO_PARENT: 2,
  DEF_TO_USE: 3,
  USE_TO_DEF: 4,
  SIBLING_CONSTRAINT: 5,
  SIBLING_OBJECTIVE: 6,
  DISCONNECTED: 15
});

export const AST_REL_DUAL = Object.freeze([
  0,  // 0 <-> 0 (self)
  2,  // 1 <-> 2 (parent <-> child)
  1,  // 2 <-> 1
  4,  // 3 <-> 4 (def <-> use)
  3,  // 4 <-> 3
  5,  // 5 <-> 5 (symmetric sibling constraint)
  6,  // 6 <-> 6 (symmetric sibling objective)
  7, 8, 9, 10, 11, 12, 13, 14, 15
]);

// =============================================================================
// 2. Factored Gloat16 Codec & Canonical FibSponge Hashing
// =============================================================================

/**
 * Resolve factored gloat16 logit dimensions for a uniform_glog codec.
 * `GLOAT16_UNIFORM_252` (`sub252_harmonic`) -> 385 = 2 (sign) + 131 (octave) + 252 (subrung).
 * `sub256_compat` (`P = 256` clamped/folded compat head) -> 386 = 2 + 131 + 253.
 */
export function getFactoredGloatLogitShape(codec = GLOAT16_UNIFORM_252) {
  const isCompat = codec?.profile === 'sub256_compat' || (codec?.P ?? GLOAT_GLOG_SUB) === 256;
  const fineCount = isCompat ? 253 : GLOAT_GLOG_SUB;
  const signCount = 2;
  const coarseCount = GLOAT_COARSE_OCTAVES;
  return Object.freeze({
    profile: codec?.profile ?? 'sub252_harmonic',
    P: codec?.P ?? GLOAT_GLOG_SUB,
    signCount,
    coarseCount,
    fineCount,
    totalLogits: signCount + coarseCount + fineCount
  });
}

/**
 * Factored lossless encoding of a scalar numeric literal or raw uint16 Gloat word into
 * `(signBit in [0..1], coarseOctave in [0..130], fineSubrung in [0..251|252])`.
 */
export function encodeFactoredGloat16(valueOrWord, codec = GLOAT16_UNIFORM_252, { isRawWord = false } = {}) {
  const cfg = codec ?? GLOAT16_UNIFORM_252;
  const shape = getFactoredGloatLogitShape(cfg);
  const P = cfg.P;
  const rawWord = isRawWord
    ? (valueOrWord >>> 0) & cfg.mask
    : encodeGloat(Number(valueOrWord), cfg);

  if (rawWord === 0) {
    return {
      rawWord: 0,
      signBit: 0,
      coarseOctave: 0,
      fineSubrung: 0,
      fineHi: 0,
      fineLo: 0,
      isZero: true,
      totalLogits: shape.totalLogits
    };
  }

  const signBit = (rawWord & cfg.half) !== 0 ? 1 : 0;
  const posMag = signBit ? (((-rawWord) & cfg.mask) >>> 0) : rawWord;
  const clampedPos = Math.min(cfg.half - 1, Math.max(1, posMag));
  const coarseOctave = Math.min(shape.coarseCount - 1, Math.floor(clampedPos / P));
  const rem = clampedPos - coarseOctave * P;
  const fineSubrung = Math.min(shape.fineCount - 1, rem);
  const fineHi = Math.floor(fineSubrung / 22);
  const fineLo = fineSubrung % 22;

  return {
    rawWord,
    signBit,
    coarseOctave,
    fineSubrung,
    fineHi,
    fineLo,
    isZero: false,
    totalLogits: shape.totalLogits
  };
}

/**
 * Decodes `(signBit, coarseOctave, fineSubrung)` back to exact uint16 Gloat word and JS value.
 */
export function decodeFactoredGloat16({ signBit = 0, coarseOctave = 0, fineSubrung = 0 }, codec = GLOAT16_UNIFORM_252) {
  const cfg = codec ?? GLOAT16_UNIFORM_252;
  const P = cfg.P;
  const posMag = coarseOctave * P + fineSubrung;
  if (posMag <= 0) {
    return { rawWord: 0, value: 0 };
  }
  const safePos = Math.min(cfg.half - 1, posMag);
  const rawWord = signBit ? (((-safePos) & cfg.mask) >>> 0) : (safePos >>> 0);
  return { rawWord, value: decodeGloat(rawWord, cfg) };
}

/**
 * Pure-integer Golden Fibonacci-Knuth hash sponge for canonical alpha-normalized AST deduplication.
 */
export function computeCanonicalFibSpongeHash(tokenIds) {
  let h0 = 0x9E3779B9 >>> 0;
  let h1 = 0xBB67AE85 >>> 0;
  for (let i = 0; i < tokenIds.length; i++) {
    const t = tokenIds[i] >>> 0;
    h0 = Math.imul(h0 ^ (t + 0x9E3779B9 + ((h0 << 6) >>> 0) + (h0 >>> 2)), 2654435761) >>> 0;
    h1 = Math.imul(h1 ^ ((h0 >>> 16) ^ t), 2246822519) >>> 0;
    h0 ^= h1 >>> 13;
  }
  return `${h0.toString(16).padStart(8, '0')}${h1.toString(16).padStart(8, '0')}`;
}

// =============================================================================
// 3. Canonical De Bruijn AST Alpha-Normalization & Prefix Factorization
// =============================================================================

function mapAstNodeToOpId(node) {
  switch (node.kind) {
    case 'lit':
      if (typeof node.value === 'boolean') return AST_OP_ID.BOOL;
      return AST_OP_ID.GLOAT;
    case 'var':
      return AST_OP_ID.VAR;
    case 'unary':
      if (node.op === '-') return AST_OP_ID.NEG;
      if (node.op === 'not') return AST_OP_ID.NOT;
      return AST_OP_ID.NEG;
    case 'bin':
      switch (node.op) {
        case '+': return AST_OP_ID.ADD;
        case '-': return AST_OP_ID.SUB;
        case '*': return AST_OP_ID.MUL;
        case '/': return AST_OP_ID.DIV;
        case '%': return AST_OP_ID.MOD;
        case '^': return AST_OP_ID.POW;
        case '==': return AST_OP_ID.EQ;
        case '<>': return AST_OP_ID.NEQ;
        case '<': return AST_OP_ID.LT;
        case '<=': return AST_OP_ID.LE;
        case '>': return AST_OP_ID.LT;  // canonicalize a > b -> LT(b, a)
        case '>=': return AST_OP_ID.LE; // canonicalize a >= b -> LE(b, a)
        case 'and': return AST_OP_ID.AND;
        case 'or': return AST_OP_ID.OR;
        default: return AST_OP_ID.ADD;
      }
    case 'ternary':
      return AST_OP_ID.TERNARY;
    case 'call':
      switch (node.fn) {
        case 'abs': return AST_OP_ID.ABS;
        case 'glog': return AST_OP_ID.GLOG;
        case 'gexp': return AST_OP_ID.GEXP;
        case 'softplus':
        case 'goldenSoftplus': return AST_OP_ID.SOFTPLUS;
        case 'sinh':
        case 'goldenSinh': return AST_OP_ID.SINH;
        case 'sin':
        case 'cos': return AST_OP_ID.SIN;
        case 'min': return AST_OP_ID.MIN;
        case 'max': return AST_OP_ID.MAX;
        default: return AST_OP_ID.ABS;
      }
    default:
      return AST_OP_ID.GLOAT;
  }
}

/**
 * Assign canonical alpha-normalized de Bruijn indices `[0..31]` to AST variables
 * without ever preserving domain-specific symbol strings.
 */
export function canonicalizeAstDeBruijn(astOrExpr, orderedBinders = []) {
  const ast = typeof astOrExpr === 'string' ? compileExpression(astOrExpr) : astOrExpr;
  const binderMap = new Map();
  for (const b of orderedBinders) {
    if (b && !binderMap.has(b) && binderMap.size < TOKEN_BANDS.VAR_COUNT) {
      binderMap.set(b, binderMap.size);
    }
  }

  let nextNodeIdx = 0;
  const nodes = [];
  const edges = []; // { from, to, rel }

  function visit(node, parentIdx = -1) {
    if (!node || typeof node !== 'object') {
      const idx = nextNodeIdx++;
      nodes.push({ idx, kind: 'lit', opId: AST_OP_ID.GLOAT, value: 0, parentIdx });
      return idx;
    }

    // Normalize +x unary noop
    if (node.kind === 'unary' && node.op === '+') {
      return visit(node.arg, parentIdx);
    }

    const opId = mapAstNodeToOpId(node);
    const idx = nextNodeIdx++;
    const rec = { idx, kind: node.kind, opId, value: node.value, dbIndex: null, children: [], parentIdx };
    nodes.push(rec);

    if (parentIdx >= 0) {
      edges.push({ from: parentIdx, to: idx, rel: AST_REL_BUCKET.PARENT_TO_CHILD });
      edges.push({ from: idx, to: parentIdx, rel: AST_REL_BUCKET.CHILD_TO_PARENT });
    }

    if (node.kind === 'var') {
      if (!binderMap.has(node.name)) {
        const assigned = Math.min(TOKEN_BANDS.VAR_COUNT - 1, binderMap.size);
        binderMap.set(node.name, assigned);
      }
      rec.dbIndex = binderMap.get(node.name);
      return idx;
    }

    if (node.kind === 'unary') {
      rec.children.push(visit(node.arg, idx));
    } else if (node.kind === 'bin') {
      const swap = node.op === '>' || node.op === '>=';
      const first = swap ? node.right : node.left;
      const second = swap ? node.left : node.right;
      rec.children.push(visit(first, idx));
      rec.children.push(visit(second, idx));
    } else if (node.kind === 'ternary') {
      rec.children.push(visit(node.cond, idx));
      rec.children.push(visit(node.whenTrue, idx));
      rec.children.push(visit(node.whenFalse, idx));
    } else if (node.kind === 'call') {
      const args = Array.isArray(node.args) ? node.args : [];
      const expected = AST_OP_ARITY[opId] ?? 1;
      for (let a = 0; a < expected; a++) {
        rec.children.push(visit(args[a] ?? { kind: 'lit', value: 0 }, idx));
      }
    }
    return idx;
  }

  visit(ast, -1);

  // Add symmetric def-use edges between same de Bruijn binder occurrences
  const usesByDb = new Map();
  for (const n of nodes) {
    if (n.dbIndex !== null) {
      if (!usesByDb.has(n.dbIndex)) usesByDb.set(n.dbIndex, []);
      usesByDb.get(n.dbIndex).push(n.idx);
    }
  }
  for (const occs of usesByDb.values()) {
    const defNode = occs[0];
    for (let j = 1; j < occs.length; j++) {
      edges.push({ from: defNode, to: occs[j], rel: AST_REL_BUCKET.DEF_TO_USE });
      edges.push({ from: occs[j], to: defNode, rel: AST_REL_BUCKET.USE_TO_DEF });
    }
  }

  return {
    rootIdx: 0,
    nodes,
    edges,
    binderCount: binderMap.size
  };
}

/**
 * Builds an involutive N x N `relIdx` bucket matrix (`Uint32Array(N * N)`) from canonical AST nodes & edges,
 * satisfying `INV-N5` dual symmetry `rel[v, u] === AST_REL_DUAL[rel[u, v]]`.
 */
export function buildAstRelativeIndexMatrix(canonicalAst, maxNodes = null) {
  const N = Math.max(1, maxNodes ?? canonicalAst.nodes.length);
  const rel = new Uint32Array(N * N);
  rel.fill(AST_REL_BUCKET.DISCONNECTED);
  for (let i = 0; i < N; i++) {
    rel[i * N + i] = AST_REL_BUCKET.SELF;
  }
  for (const e of canonicalAst.edges) {
    if (e.from < N && e.to < N) {
      rel[e.from * N + e.to] = e.rel & 15;
    }
  }
  return rel;
}

/**
 * Encodes a GoldenProcessSpec, raw DSL string, or expression AST into:
 *  - `tokens`: `Uint32Array` of pure byte tokens in `[0..255]` (`VOCAB <= 256`)
 *  - `factoredGloats`: list of `{ offset, signBit, coarseOctave, fineSubrung, rawWord, totalLogits }`
 *  - `relIdx`: `Uint32Array` involutive AST graph adjacency matrix
 *  - `canonicalHash`: deterministic FibSponge hex key invariant under alpha-renaming
 */
export function encodeSpecToFactoredASTTokens(specOrDsl, { codec = GLOAT16_UNIFORM_252, maxSeqLen = CAUSAL_MAX_SEQ_POSITIVE } = {}) {
  let astList = [];
  let orderedBinders = [];

  if (typeof specOrDsl === 'string') {
    if (/\b(process|game)\s+[A-Za-z_]/.test(specOrDsl)) {
      const parsed = parseGoldenProcessDSL(specOrDsl);
      return encodeSpecToFactoredASTTokens(parsed, { codec, maxSeqLen });
    }
    astList = [compileExpression(specOrDsl)];
  } else if (specOrDsl && Array.isArray(specOrDsl.axes)) {
    orderedBinders = [
      ...specOrDsl.axes.map((a) => a.name),
      ...(specOrDsl.stateVars ?? []).map((s) => s.name),
      ...(specOrDsl.letBindings ?? []).map((l) => l.name)
    ];
    for (const lb of specOrDsl.letBindings ?? []) {
      if (lb.ast) astList.push(lb.ast);
    }
    for (const ot of specOrDsl.objectiveTerms ?? []) {
      if (ot.ast) astList.push(ot.ast);
    }
    for (const inv of specOrDsl.invariants ?? []) {
      if (inv.ast) astList.push(inv.ast);
    }
    if (astList.length === 0) {
      astList.push({ kind: 'var', name: orderedBinders[0] ?? 'd0' });
    }
  } else if (specOrDsl && typeof specOrDsl === 'object' && specOrDsl.kind) {
    astList = [specOrDsl];
  } else {
    throw new TypeError('encodeSpecToFactoredASTTokens expects a spec object, DSL string, or compiled expression AST');
  }

  const stream = [AST_OP_ID.BOS];
  const factoredGloats = [];
  let primaryCanonicalAst = null;

  for (let c = 0; c < astList.length; c++) {
    if (c > 0) stream.push(AST_OP_ID.CLAUSE_OBJ);
    const can = canonicalizeAstDeBruijn(astList[c], orderedBinders);
    if (!primaryCanonicalAst) primaryCanonicalAst = can;

    for (const n of can.nodes) {
      stream.push(n.opId);
      if (n.opId === AST_OP_ID.GLOAT) {
        const fg = encodeFactoredGloat16(Number(n.value ?? 0), codec);
        factoredGloats.push({ tokenOffset: stream.length, ...fg });
        stream.push(TOKEN_BANDS.GLOAT_SIGN_START + fg.signBit);
        stream.push(TOKEN_BANDS.GLOAT_OCT_START + fg.coarseOctave);
        stream.push(TOKEN_BANDS.GLOAT_FINE_HI_START + fg.fineHi);
        stream.push(TOKEN_BANDS.GLOAT_FINE_LO_START + fg.fineLo);
      } else if (n.opId === AST_OP_ID.VAR) {
        stream.push(TOKEN_BANDS.VAR_START + (n.dbIndex | 0));
      }
    }
  }
  stream.push(AST_OP_ID.EOS);

  const clipped = stream.length > maxSeqLen
    ? [...stream.slice(0, maxSeqLen - 1), AST_OP_ID.EOS]
    : stream;
  const tokens = Uint32Array.from(clipped);
  const relIdx = buildAstRelativeIndexMatrix(primaryCanonicalAst);
  const canonicalHash = computeCanonicalFibSpongeHash(tokens);

  return {
    tokens,
    factoredGloats,
    relIdx,
    canonicalAst: primaryCanonicalAst,
    canonicalHash,
    logitShape: getFactoredGloatLogitShape(codec),
    vocabSize: CAUSAL_MAX_VOCAB_POSITIVE
  };
}

// =============================================================================
// 4. Positive LL(1) Pushdown Automaton A+(G+) (Zero Negative Bans)
// =============================================================================

const PDA_SYM = Object.freeze({
  EXPR: 'EXPR',
  VAR_SLOT: 'VAR_SLOT',
  GLOAT_SIGN: 'GLOAT_SIGN',
  GLOAT_OCT: 'GLOAT_OCT',
  GLOAT_FINE_HI: 'GLOAT_FINE_HI',
  GLOAT_FINE_LO: 'GLOAT_FINE_LO',
  CLAUSE_OR_EOS: 'CLAUSE_OR_EOS'
});

const UNARY_EXPR_OPS = [
  AST_OP_ID.NEG, AST_OP_ID.NOT, AST_OP_ID.ABS,
  AST_OP_ID.GLOG, AST_OP_ID.GEXP, AST_OP_ID.SOFTPLUS,
  AST_OP_ID.SINH, AST_OP_ID.SIN
];

const BINARY_EXPR_OPS = [
  AST_OP_ID.ADD, AST_OP_ID.SUB, AST_OP_ID.MUL, AST_OP_ID.DIV,
  AST_OP_ID.MOD, AST_OP_ID.POW, AST_OP_ID.MIN, AST_OP_ID.MAX,
  AST_OP_ID.EQ, AST_OP_ID.NEQ, AST_OP_ID.LT, AST_OP_ID.LE,
  AST_OP_ID.AND, AST_OP_ID.OR
];

const ATOMIC_EXPR_OPS = [
  AST_OP_ID.GLOAT,
  AST_OP_ID.VAR,
  AST_OP_ID.CONST_PHI,
  AST_OP_ID.BOOL
];

function setMaskBit(mask, tokId) {
  const id = tokId & 255;
  mask[id >>> 5] |= 1 << (id & 31);
}

/**
 * Checks if token `tokId` is positively allowed in 8-word bitmask `Uint32Array(8)`.
 */
export function isTokenAllowedInMask(mask, tokId) {
  if (tokId < 0 || tokId >= 256) return false;
  return ((mask[tokId >>> 5] >>> (tokId & 31)) & 1) !== 0;
}

/**
 * Positive LL(1) Pushdown Automaton `A+(G+)` generating positive valid-token masks `Uint32Array(8)`
 * over `V = [0..255]`, guaranteeing 100% grammatical & termination soundness of generated ASTs.
 */
export class GoldenPositivePushdownAutomaton {
  constructor({ numBoundVars = 4, maxTokens = 64, allowMultiClause = false, codec = GLOAT16_UNIFORM_252 } = {}) {
    this.numBoundVars = Math.max(1, Math.min(TOKEN_BANDS.VAR_COUNT, numBoundVars | 0));
    this.maxTokens = Math.max(8, Math.min(CAUSAL_MAX_SEQ_POSITIVE, maxTokens | 0));
    this.allowMultiClause = Boolean(allowMultiClause);
    this.codec = codec;
    this.reset();
  }

  reset() {
    this.started = false;
    this.finished = false;
    this.stepCount = 0;
    this.pendingGloatOct = 0;
    this.pendingFineHi = 0;
    // LIFO stack of nonterminals remaining to expand
    this.stack = [PDA_SYM.CLAUSE_OR_EOS, PDA_SYM.EXPR];
  }

  /**
   * Computes minimum tokens needed to finish every symbol currently on the stack.
   */
  _minRemainingCost() {
    let cost = 0;
    for (let i = 0; i < this.stack.length; i++) {
      const s = this.stack[i];
      if (s === PDA_SYM.EXPR) cost += 1; // nullary CONST_PHI / BOOL costs 1
      else if (s === PDA_SYM.VAR_SLOT || s === PDA_SYM.GLOAT_SIGN || s === PDA_SYM.GLOAT_OCT || s === PDA_SYM.GLOAT_FINE_HI || s === PDA_SYM.GLOAT_FINE_LO) cost += 1;
      else if (s === PDA_SYM.CLAUSE_OR_EOS) cost += 1;
    }
    return cost;
  }

  /**
   * Returns positive bitmask `Uint32Array(8)` enabling strictly legal next token IDs `[0..255]`.
   */
  getValidNextTokenMask() {
    const mask = new Uint32Array(8);
    if (this.finished) return mask;

    if (!this.started) {
      setMaskBit(mask, AST_OP_ID.BOS);
      return mask;
    }

    if (this.stack.length === 0) {
      setMaskBit(mask, AST_OP_ID.EOS);
      return mask;
    }

    const top = this.stack[this.stack.length - 1];
    const remainingBudget = this.maxTokens - this.stepCount - 1; // reserve after emitting 1 token
    const minCostAfter = this._minRemainingCost() - 1;

    switch (top) {
      case PDA_SYM.CLAUSE_OR_EOS:
        setMaskBit(mask, AST_OP_ID.EOS);
        if (this.allowMultiClause && remainingBudget >= minCostAfter + 2) {
          setMaskBit(mask, AST_OP_ID.CLAUSE_OBJ);
        }
        break;

      case PDA_SYM.EXPR:
        setMaskBit(mask, AST_OP_ID.CONST_PHI);
        setMaskBit(mask, AST_OP_ID.BOOL);
        if (remainingBudget >= minCostAfter + 1) {
          setMaskBit(mask, AST_OP_ID.VAR);
        }
        if (remainingBudget >= minCostAfter + 4) {
          setMaskBit(mask, AST_OP_ID.GLOAT);
        }
        if (remainingBudget >= minCostAfter + 1) {
          for (const op of UNARY_EXPR_OPS) setMaskBit(mask, op);
        }
        if (remainingBudget >= minCostAfter + 2) {
          for (const op of BINARY_EXPR_OPS) setMaskBit(mask, op);
        }
        if (remainingBudget >= minCostAfter + 3) {
          setMaskBit(mask, AST_OP_ID.TERNARY);
        }
        break;

      case PDA_SYM.VAR_SLOT:
        for (let v = 0; v < this.numBoundVars; v++) {
          setMaskBit(mask, TOKEN_BANDS.VAR_START + v);
        }
        break;

      case PDA_SYM.GLOAT_SIGN:
        setMaskBit(mask, TOKEN_BANDS.GLOAT_SIGN_START);
        setMaskBit(mask, TOKEN_BANDS.GLOAT_SIGN_START + 1);
        break;

      case PDA_SYM.GLOAT_OCT: {
        const P = this.codec.P;
        const maxOct = Math.min(TOKEN_BANDS.GLOAT_OCT_COUNT - 1, Math.floor((this.codec.half - 1) / P));
        for (let oct = 0; oct <= maxOct; oct++) {
          setMaskBit(mask, TOKEN_BANDS.GLOAT_OCT_START + oct);
        }
        break;
      }

      case PDA_SYM.GLOAT_FINE_HI: {
        const maxHi = Math.floor((this.codec.P - 1) / 22);
        for (let hi = 0; hi <= maxHi; hi++) {
          if (this.pendingGloatOct * this.codec.P + hi * 22 <= this.codec.half - 1) {
            setMaskBit(mask, TOKEN_BANDS.GLOAT_FINE_HI_START + hi);
          }
        }
        break;
      }

      case PDA_SYM.GLOAT_FINE_LO: {
        const maxRem = Math.min(this.codec.P - 1, (this.codec.half - 1) - this.pendingGloatOct * this.codec.P);
        for (let lo = 0; lo < 22; lo++) {
          const fine = this.pendingFineHi * 22 + lo;
          if (fine <= maxRem) {
            setMaskBit(mask, TOKEN_BANDS.GLOAT_FINE_LO_START + lo);
          }
        }
        break;
      }

      default:
        break;
    }

    return mask;
  }

  /**
   * Advances PDA state on positive legal token `tokId`. Throws positively on grammar mismatch.
   */
  step(tokId) {
    const mask = this.getValidNextTokenMask();
    if (!isTokenAllowedInMask(mask, tokId)) {
      throw new RangeError(`A+(G+) positive grammar violation: token ${tokId} invalid at step=${this.stepCount}, top=${this.stack[this.stack.length - 1]}`);
    }

    this.stepCount += 1;

    if (!this.started) {
      this.started = true;
      return;
    }

    const top = this.stack.pop();
    if (top === PDA_SYM.CLAUSE_OR_EOS) {
      if (tokId === AST_OP_ID.EOS) {
        this.finished = true;
        return;
      }
      this.stack.push(PDA_SYM.CLAUSE_OR_EOS);
      this.stack.push(PDA_SYM.EXPR);
      return;
    }

    if (top === PDA_SYM.GLOAT_OCT) {
      this.pendingGloatOct = tokId - TOKEN_BANDS.GLOAT_OCT_START;
      return;
    }
    if (top === PDA_SYM.GLOAT_FINE_HI) {
      this.pendingFineHi = tokId - TOKEN_BANDS.GLOAT_FINE_HI_START;
      return;
    }
    if (top !== PDA_SYM.EXPR) {
      return;
    }

    if (tokId === AST_OP_ID.VAR) {
      this.stack.push(PDA_SYM.VAR_SLOT);
      return;
    }
    if (tokId === AST_OP_ID.GLOAT) {
      // LIFO order so stream emits: SIGN -> OCT -> FINE_HI -> FINE_LO
      this.stack.push(PDA_SYM.GLOAT_FINE_LO);
      this.stack.push(PDA_SYM.GLOAT_FINE_HI);
      this.stack.push(PDA_SYM.GLOAT_OCT);
      this.stack.push(PDA_SYM.GLOAT_SIGN);
      return;
    }
    const arity = AST_OP_ARITY[tokId] ?? 0;
    for (let a = 0; a < arity; a++) {
      this.stack.push(PDA_SYM.EXPR);
    }
  }
}

/**
 * Decodes a positive-grammar AST token stream back into AST object(s) executable by `evalCompiledExprPureGolden`.
 */
export function decodeFactoredASTTokensToAST(tokens, { codec = GLOAT16_UNIFORM_252, varNames = null } = {}) {
  const seq = Array.from(tokens);
  let pos = seq[0] === AST_OP_ID.BOS ? 1 : 0;

  const opNameBin = {
    [AST_OP_ID.ADD]: '+', [AST_OP_ID.SUB]: '-', [AST_OP_ID.MUL]: '*', [AST_OP_ID.DIV]: '/',
    [AST_OP_ID.MOD]: '%', [AST_OP_ID.POW]: '^', [AST_OP_ID.EQ]: '==', [AST_OP_ID.NEQ]: '<>',
    [AST_OP_ID.LT]: '<', [AST_OP_ID.LE]: '<=', [AST_OP_ID.AND]: 'and', [AST_OP_ID.OR]: 'or'
  };
  const callName1 = {
    [AST_OP_ID.ABS]: 'abs', [AST_OP_ID.GLOG]: 'glog', [AST_OP_ID.GEXP]: 'gexp',
    [AST_OP_ID.SOFTPLUS]: 'golden_softplus', [AST_OP_ID.SINH]: 'golden_sinh', [AST_OP_ID.SIN]: 'sin'
  };

  function parseExpr() {
    if (pos >= seq.length) throw new Error('Unexpected end of AST token stream');
    const tok = seq[pos++];
    if (tok === AST_OP_ID.CONST_PHI) return { kind: 'lit', value: (1 + Math.sqrt(5)) * 0.5 };
    if (tok === AST_OP_ID.BOOL) return { kind: 'lit', value: true };
    if (tok === AST_OP_ID.VAR) {
      const slotTok = seq[pos++];
      const slot = slotTok - TOKEN_BANDS.VAR_START;
      const name = varNames?.[slot] ?? `d${slot}`;
      return { kind: 'var', name };
    }
    if (tok === AST_OP_ID.GLOAT) {
      const signBit = seq[pos++] - TOKEN_BANDS.GLOAT_SIGN_START;
      const coarseOctave = seq[pos++] - TOKEN_BANDS.GLOAT_OCT_START;
      const fineHi = seq[pos++] - TOKEN_BANDS.GLOAT_FINE_HI_START;
      const fineLo = seq[pos++] - TOKEN_BANDS.GLOAT_FINE_LO_START;
      const fineSubrung = fineHi * 22 + fineLo;
      const dec = decodeFactoredGloat16({ signBit, coarseOctave, fineSubrung }, codec);
      return { kind: 'lit', value: dec.value, gloatWord: dec.rawWord };
    }
    if (tok === AST_OP_ID.NEG) return { kind: 'unary', op: '-', arg: parseExpr() };
    if (tok === AST_OP_ID.NOT) return { kind: 'unary', op: 'not', arg: parseExpr() };
    if (callName1[tok]) return { kind: 'call', fn: callName1[tok], args: [parseExpr()] };
    if (tok === AST_OP_ID.MIN) return { kind: 'call', fn: 'min', args: [parseExpr(), parseExpr()] };
    if (tok === AST_OP_ID.MAX) return { kind: 'call', fn: 'max', args: [parseExpr(), parseExpr()] };
    if (opNameBin[tok]) return { kind: 'bin', op: opNameBin[tok], left: parseExpr(), right: parseExpr() };
    if (tok === AST_OP_ID.TERNARY) {
      return { kind: 'ternary', cond: parseExpr(), whenTrue: parseExpr(), whenFalse: parseExpr() };
    }
    throw new Error(`Unexpected AST opcode ${tok} at pos=${pos - 1}`);
  }

  const asts = [parseExpr()];
  while (pos < seq.length && seq[pos] === AST_OP_ID.CLAUSE_OBJ) {
    pos += 1;
    asts.push(parseExpr());
  }
  return { asts, endedCleanly: seq[pos] === AST_OP_ID.EOS };
}

// =============================================================================
// 5. Causal Golden Generator (WebGPU Causal TF + Pisano/Cassini Rotor, zero BERT)
// =============================================================================

/**
 * Pure-integer `A+(G+)`-masked Causal Golden Generator combining:
 *  - `GoldenCausalTransformerWebGPU` (`mulMode: 'gloat16_uniform'`, `inMode: 'tokens'`, `enableCassiniSSM: true`)
 *    for hardware Dawn WebGPU next-op induction training & evaluation
 *  - Integer Cassini-Rotor State + `GoldenPositivePushdownAutomaton` (`A+(G+)`) for strictly grammar-valid
 *    autoregressive AST + factored `gloat16` token synthesis (`seqLen <= 512`, vocab `<= 256`).
 */
export class GoldenCausalASTGenerator {
  constructor(device = null, config = {}) {
    this.device = device;
    this.codec = config.codec ?? GLOAT16_UNIFORM_252;
    this.vocabSize = Math.min(CAUSAL_MAX_VOCAB_POSITIVE, config.vocabSize ?? 256);
    this.seqLen = Math.min(CAUSAL_MAX_SEQ_POSITIVE, config.seqLen ?? 128);
    this.numOpClasses = Math.min(256, config.numOpClasses ?? this.vocabSize);
    this.gpuSeqLen = Math.min(CAUSAL_MAX_SEQ_POSITIVE, config.gpuSeqLen ?? 16);
    this._gpuInitialized = false;
    this._factoredGpuInitialized = false;
    this.gpuModel = device
      ? new GoldenCausalTransformerWebGPU(device, {
          inMode: 'tokens',
          vocabSize: this.vocabSize,
          seqLen: this.gpuSeqLen,
          dModel: config.dModel ?? 64,
          numHeads: config.numHeads ?? 4,
          ffnDim: config.ffnDim ?? 128,
          numLayers: config.numLayers ?? 2,
          numClasses: this.numOpClasses,
          mulMode: 'gloat16_uniform',
          enablePisanoRoPE: true,
          enableCassiniSSM: true,
          actCap: config.actCap ?? 1597,
          seed: config.seed ?? 1597,
          batchSize: config.batchSize ?? 32
        })
      : null;

    const factoredShape = getFactoredGloatLogitShape(this.codec);
    this.factoredHeadModel = device && config.enableFactoredGloatGpu
      ? new GoldenCausalTransformerWebGPU(device, {
          inMode: 'tokens',
          vocabSize: this.vocabSize,
          seqLen: Math.min(64, this.gpuSeqLen),
          dModel: config.dModel ?? 64,
          numHeads: config.numHeads ?? 4,
          ffnDim: config.ffnDim ?? 128,
          numLayers: config.numLayers ?? 2,
          numClasses: factoredShape.totalLogits, // 385 (sub252) or 386 (sub256_compat)
          mulMode: 'gloat16_uniform',
          enablePisanoRoPE: true,
          enableCassiniSSM: true,
          actCap: config.actCap ?? 1597,
          seed: (config.seed ?? 1597) + 13,
          batchSize: config.batchSize ?? 32
        })
      : null;

    // Integer transition counts for fast online calibrated Causal Golden priors
    this.bigramScores = new Int32Array(this.vocabSize * this.vocabSize);
    this.bigramCounts = new Int32Array(this.vocabSize);
    this.fittedSamples = 0;
  }

  /**
   * Trains the integer bigram priors + continuously trains the live Dawn WebGPU
   * `GoldenCausalTransformerWebGPU` (`mulMode: 'gloat16_uniform'`) next-token predictor
   * (using swapDatasetsGPU on subsequent updates to retain learned Dirty-Dorf weights).
   */
  async fitPrefixPredictor(trainTokenStreams, valTokenStreams = [], { epochs = 8 } = {}) {
    for (const seq of trainTokenStreams) {
      const toks = seq.tokens ?? seq;
      for (let i = 0; i + 1 < toks.length; i++) {
        const cur = toks[i] & 255;
        const nxt = toks[i + 1] & 255;
        this.bigramScores[cur * this.vocabSize + nxt] += 13; // F_7 quantum increment
        this.bigramCounts[cur] += 1;
      }
      this.fittedSamples += 1;
    }

    if (!this.gpuModel || trainTokenStreams.length === 0) {
      return { trainedGpu: false, fittedSamples: this.fittedSamples };
    }

    const T = this.gpuModel.config.seqLen;
    const toSplitSamples = (streams) => {
      const out = [];
      for (const s of streams) {
        const toks = s.tokens ?? s;
        for (let pos = 1; pos < toks.length; pos++) {
          const target = toks[pos] & 255;
          if (target >= this.numOpClasses) continue;
          const winBuf = new Uint32Array(T);
          const start = Math.max(0, pos - T);
          const len = pos - start;
          for (let j = 0; j < len; j++) {
            winBuf[T - len + j] = toks[start + j] & 255;
          }
          out.push({ tokens: winBuf, label: target });
        }
      }
      return out;
    };

    const trainSamples = toSplitSamples(trainTokenStreams);
    const valSamples = toSplitSamples(valTokenStreams.length > 0 ? valTokenStreams : trainTokenStreams);
    if (trainSamples.length === 0) {
      return { trainedGpu: false, fittedSamples: this.fittedSamples };
    }

    if (!this._gpuInitialized) {
      await this.gpuModel.initPipelines();
      this.gpuModel.setup(trainSamples, valSamples, valSamples);
      this._gpuInitialized = true;
    } else {
      this.gpuModel.swapDatasetsGPU(trainSamples, valSamples, valSamples);
    }

    let bestVal = -1;
    for (let ep = 1; ep <= epochs; ep++) {
      await this.gpuModel.trainEpoch(ep);
      if (ep === 1 || ep === epochs || ep % 2 === 0) {
        const v = await this.gpuModel.evaluate('val');
        if (v.acc > bestVal) bestVal = v.acc;
      }
    }
    const testEval = await this.gpuModel.evaluate('test');

    // Also continuously update the GPU 385/386 factored gloat16 head when enabled
    let factoredTestAcc = null;
    if (this.factoredHeadModel) {
      const fT = this.factoredHeadModel.config.seqLen;
      const shape = getFactoredGloatLogitShape(this.codec);
      const toFactoredSamples = (streams) => {
        const out = [];
        for (const s of streams) {
          const toks = s.tokens ?? s;
          for (const fg of s.factoredGloats ?? []) {
            const winSign = new Uint32Array(fT);
            const pos = Math.min(toks.length, fg.tokenOffset);
            const len = Math.min(fT, pos);
            for (let j = 0; j < len; j++) winSign[fT - len + j] = toks[pos - len + j] & 255;
            out.push({ tokens: winSign, label: fg.signBit });
            out.push({ tokens: winSign, label: shape.signCount + fg.coarseOctave });
            out.push({ tokens: winSign, label: shape.signCount + shape.coarseCount + fg.fineSubrung });
          }
        }
        return out;
      };
      const fTrain = toFactoredSamples(trainTokenStreams);
      const fVal = toFactoredSamples(valTokenStreams.length > 0 ? valTokenStreams : trainTokenStreams);
      if (fTrain.length > 0 && fVal.length > 0) {
        if (!this._factoredGpuInitialized) {
          await this.factoredHeadModel.initPipelines();
          this.factoredHeadModel.setup(fTrain, fVal, fVal);
          this._factoredGpuInitialized = true;
        } else {
          this.factoredHeadModel.swapDatasetsGPU(fTrain, fVal, fVal);
        }
        for (let ep = 1; ep <= Math.min(4, epochs); ep++) {
          await this.factoredHeadModel.trainEpoch(ep);
        }
        const fe = await this.factoredHeadModel.evaluate('test');
        factoredTestAcc = fe.acc;
      }
    }

    return {
      trainedGpu: true,
      fittedSamples: this.fittedSamples,
      mulMode: this.gpuModel.config.mulMode,
      actCap: this.gpuModel.config.actCap,
      seqLen: this.gpuSeqLen,
      numClasses: this.numOpClasses,
      trainCount: trainSamples.length,
      valAcc: bestVal,
      testAcc: testEval.acc,
      factoredTestAcc
    };
  }

  _finalizeGeneratedStream(emitted, factoredLogits, numBoundVars) {
    const tokens = Uint32Array.from(emitted);
    const decoded = decodeFactoredASTTokensToAST(tokens, { codec: this.codec });
    const varNames = Array.from({ length: numBoundVars }, (_, i) => `d${i}`);
    const sampleEnv = {};
    for (let i = 0; i < numBoundVars; i++) {
      sampleEnv[varNames[i]] = (i + 1) * 0.5;
    }
    const pureGoldenValues = decoded.asts.map((a) => evalCompiledExprPureGolden(a, sampleEnv, this.codec));

    return {
      tokens,
      endedCleanly: decoded.endedCleanly,
      asts: decoded.asts,
      pureGoldenValues,
      factoredLogitSnapshots: factoredLogits,
      canonicalHash: computeCanonicalFibSpongeHash(tokens)
    };
  }

  /**
   * Generates a pure-integer autoregressive token stream on Dawn WebGPU via `forwardNextLogitsGPU`,
   * strictly constrained at every step by `A+(G+)` positive pushdown bitmasks.
   */
  async generateGPU({ seed = 1597, numBoundVars = 3, maxTokens = 48, allowMultiClause = false } = {}) {
    if (!this.gpuModel || !this._gpuInitialized) {
      throw new Error('GoldenCausalASTGenerator.generateGPU requires an initialized GPU gpuModel (call fitPrefixPredictor first)');
    }
    const pda = new GoldenPositivePushdownAutomaton({
      numBoundVars,
      maxTokens: Math.min(this.seqLen, maxTokens),
      allowMultiClause,
      codec: this.codec
    });

    const emitted = [];
    const factoredLogits = [];
    let rotorState = new Int32Array(10);
    for (let c = 0; c < 10; c++) {
      rotorState[c] = ((seed + c * 13) % 13) + 1;
    }

    while (!pda.finished && emitted.length < this.seqLen) {
      const mask = pda.getValidNextTokenMask();
      let bestTok = -1;

      if (emitted.length === 0) {
        bestTok = AST_OP_ID.BOS;
      } else {
        const { logitsBatch } = await this.gpuModel.forwardNextLogitsGPU([emitted], { mask8WordsBatch: [mask] });
        const gpuLogits = logitsBatch[0];
        const prevTok = emitted[emitted.length - 1];
        const rowOff = prevTok * this.vocabSize;
        let bestScore = -2147483648;
        for (let t = 0; t < this.vocabSize; t++) {
          if (!isTokenAllowedInMask(mask, t)) continue;
          rotorState = cassiniRotorRStep(rotorState, (emitted.length + t + 1) % 7);
          const rotorJitter = ((rotorState[0] * 2654435761) >>> 26) & 31;
          const gpuScore = t < gpuLogits.length ? gpuLogits[t] : Math.min(987, this.bigramScores[rowOff + t]);
          const score = gpuScore + rotorJitter;
          if (score > bestScore) {
            bestScore = score;
            bestTok = t;
          }
        }
      }

      if (bestTok < 0) {
        throw new Error('GoldenCausalASTGenerator.generateGPU: empty A+(G+) legal continuation mask before EOS');
      }
      if (bestTok >= TOKEN_BANDS.GLOAT_SIGN_START && bestTok < TOKEN_BANDS.GLOAT_SIGN_START + TOKEN_BANDS.GLOAT_SIGN_COUNT) {
        const shape = getFactoredGloatLogitShape(this.codec);
        factoredLogits.push(new Int32Array(shape.totalLogits));
      }
      pda.step(bestTok);
      emitted.push(bestTok);
    }

    return {
      ...this._finalizeGeneratedStream(emitted, factoredLogits, numBoundVars),
      executedOnGpu: true
    };
  }

  /**
   * Generates a pure-integer autoregressive token stream strictly constrained by `A+(G+)` positive PDA masks
   * and Cassini-Rotor deterministic golden perturbations. Returns stream + factored gloat logits + invariants.
   */
  generate({ seed = 1597, numBoundVars = 3, maxTokens = 48, allowMultiClause = false } = {}) {
    const pda = new GoldenPositivePushdownAutomaton({
      numBoundVars,
      maxTokens: Math.min(this.seqLen, maxTokens),
      allowMultiClause,
      codec: this.codec
    });

    const emitted = [];
    const factoredLogits = [];
    let rotorState = new Int32Array(10);
    for (let c = 0; c < 10; c++) {
      rotorState[c] = ((seed + c * 13) % 13) + 1;
    }

    while (!pda.finished && emitted.length < this.seqLen) {
      const mask = pda.getValidNextTokenMask();
      const prevTok = emitted.length > 0 ? emitted[emitted.length - 1] : AST_OP_ID.BOS;
      const logits = new Int32Array(this.vocabSize);
      const rowOff = prevTok * this.vocabSize;

      let bestTok = -1;
      let bestScore = -2147483648;

      for (let t = 0; t < this.vocabSize; t++) {
        if (!isTokenAllowedInMask(mask, t)) {
          logits[t] = -1597; // clipped masked floor (zero -Infinity!)
          continue;
        }
        // Pure-integer Cassini rotor + Pisano perturbation + bigram score bounded in [-1597..+1597]
        rotorState = cassiniRotorRStep(rotorState, (emitted.length + t + 1) % 7);
        const phaseBias = ((rotorState[0] * 2654435761) >>> 22) & 255;
        const prior = Math.min(987, this.bigramScores[rowOff + t]);
        const score = Math.max(-1597, Math.min(1597, prior + phaseBias));
        logits[t] = score;
        if (score > bestScore) {
          bestScore = score;
          bestTok = t;
        }
      }

      if (bestTok < 0) {
        throw new Error('GoldenCausalASTGenerator: empty A+(G+) legal continuation mask before EOS');
      }

      if (bestTok >= TOKEN_BANDS.GLOAT_SIGN_START && bestTok < TOKEN_BANDS.GLOAT_SIGN_START + TOKEN_BANDS.GLOAT_SIGN_COUNT) {
        // Record factored 385/386 gloat logits snapshot at sign selection
        const shape = getFactoredGloatLogitShape(this.codec);
        factoredLogits.push(new Int32Array(shape.totalLogits));
      }

      pda.step(bestTok);
      emitted.push(bestTok);
    }

    return this._finalizeGeneratedStream(emitted, factoredLogits, numBoundVars);
  }

  async exportCheckpoint(meta = {}) {
    let gpuCheckpoint = null;
    if (this.gpuModel && this._gpuInitialized) {
      gpuCheckpoint = await this.gpuModel.exportCheckpoint({ kind: 'causal_ast_gpu', ...meta });
    }
    let factoredCheckpoint = null;
    if (this.factoredHeadModel && this._factoredGpuInitialized) {
      factoredCheckpoint = await this.factoredHeadModel.exportCheckpoint({ kind: 'causal_factored_head_gpu', ...meta });
    }
    const bigramSparse = [];
    for (let i = 0; i < this.bigramScores.length; i++) {
      if (this.bigramScores[i] !== 0) {
        bigramSparse.push([i, this.bigramScores[i]]);
      }
    }
    return {
      format: 'numerak-causal-ast-generator-v1',
      version: 1,
      createdAt: new Date().toISOString(),
      fittedSamples: this.fittedSamples,
      bigramCounts: Array.from(this.bigramCounts),
      bigramSparse,
      gpuCheckpoint,
      factoredCheckpoint,
      meta: { ...meta }
    };
  }

  async loadCheckpoint(checkpoint, dummyStreams = null) {
    if (!checkpoint || checkpoint.format !== 'numerak-causal-ast-generator-v1') {
      throw new Error(`Invalid causal AST generator checkpoint format: ${checkpoint?.format}`);
    }
    this.fittedSamples = checkpoint.fittedSamples | 0;
    this.bigramCounts.fill(0);
    if (Array.isArray(checkpoint.bigramCounts)) {
      for (let i = 0; i < Math.min(this.bigramCounts.length, checkpoint.bigramCounts.length); i++) {
        this.bigramCounts[i] = checkpoint.bigramCounts[i] | 0;
      }
    }
    this.bigramScores.fill(0);
    for (const entry of checkpoint.bigramSparse ?? []) {
      const idx = entry[0] | 0;
      if (idx >= 0 && idx < this.bigramScores.length) {
        this.bigramScores[idx] = entry[1] | 0;
      }
    }
    if (checkpoint.gpuCheckpoint && this.gpuModel) {
      if (!this._gpuInitialized) {
        const fallbackToks = Array.isArray(dummyStreams) && dummyStreams.length > 0
          ? dummyStreams
          : [encodeSpecToFactoredASTTokens('d0 + d1', { codec: this.codec })];
        await this.fitPrefixPredictor(fallbackToks, fallbackToks, { epochs: 0 });
      }
      this.gpuModel.loadCheckpoint(checkpoint.gpuCheckpoint);
    }
    if (checkpoint.factoredCheckpoint && this.factoredHeadModel && this._factoredGpuInitialized) {
      this.factoredHeadModel.loadCheckpoint(checkpoint.factoredCheckpoint);
    }
    return { fittedSamples: this.fittedSamples, restoredGpu: Boolean(checkpoint.gpuCheckpoint && this._gpuInitialized) };
  }

  destroy() {
    if (this.gpuModel) {
      this.gpuModel.destroy();
      this.gpuModel = null;
      this._gpuInitialized = false;
    }
    if (this.factoredHeadModel) {
      this.factoredHeadModel.destroy();
      this.factoredHeadModel = null;
      this._factoredGpuInitialized = false;
    }
  }
}

// =============================================================================
// 6. Neural Stability & Grammar Invariants INV-N1..N5
// =============================================================================

export function checkNeuralStabilityInvariants({
  tokens,
  relIdx = null,
  activations = null,
  gradients = null,
  softmaxDenoms = null,
  actCap = 1597,
  gradCap = 17711,
  numBoundVars = 8,
  maxTokens = CAUSAL_MAX_SEQ_POSITIVE,
  allowMultiClause = false,
  codec = GLOAT16_UNIFORM_252
} = {}) {
  const results = {};

  // INV-N1: Positive vocabulary & integer tensor contract
  results.invN1 = tokens instanceof Uint32Array || tokens instanceof Int32Array || Array.isArray(tokens);
  if (results.invN1) {
    for (let i = 0; i < tokens.length; i++) {
      if (!Number.isInteger(tokens[i]) || tokens[i] < 0 || tokens[i] >= CAUSAL_MAX_VOCAB_POSITIVE) {
        results.invN1 = false;
        break;
      }
    }
  }

  // INV-N2: Fibonacci activation and gradient amplitude bounds
  results.invN2 = true;
  if (activations) {
    for (let i = 0; i < activations.length; i++) {
      if (!Number.isInteger(activations[i]) || Math.abs(activations[i]) > actCap) {
        results.invN2 = false;
        break;
      }
    }
  }
  if (gradients && results.invN2) {
    for (let i = 0; i < gradients.length; i++) {
      if (!Number.isInteger(gradients[i]) || Math.abs(gradients[i]) > gradCap) {
        results.invN2 = false;
        break;
      }
    }
  }

  // INV-N3: Positive denominator / zero-NaN stability
  results.invN3 = true;
  if (softmaxDenoms) {
    for (let i = 0; i < softmaxDenoms.length; i++) {
      if (!Number.isInteger(softmaxDenoms[i]) || softmaxDenoms[i] < 1) {
        results.invN3 = false;
        break;
      }
    }
  }

  // INV-N4: Strict positive A+(G+) pushdown acceptance
  let invN4 = false;
  if (tokens && tokens.length >= 2) {
    try {
      const pda = new GoldenPositivePushdownAutomaton({
        numBoundVars,
        maxTokens: Math.max(maxTokens, tokens.length),
        allowMultiClause,
        codec
      });
      for (let i = 0; i < tokens.length; i++) {
        pda.step(tokens[i]);
      }
      invN4 = pda.finished;
    } catch {
      invN4 = false;
    }
  }
  results.invN4 = invN4;

  // INV-N5: Involutive relIdx dual symmetry
  let invN5 = true;
  if (relIdx) {
    const N = Math.round(Math.sqrt(relIdx.length));
    if (N * N !== relIdx.length) {
      invN5 = false;
    } else {
      for (let u = 0; u < N && invN5; u++) {
        if (relIdx[u * N + u] !== 0) invN5 = false;
        for (let v = 0; v < N; v++) {
          const edgeUV = relIdx[u * N + v];
          const edgeVU = relIdx[v * N + u];
          if (AST_REL_DUAL[edgeUV] !== edgeVU) {
            invN5 = false;
            break;
          }
        }
      }
    }
  }
  results.invN5 = invN5;
  results.allPassed = Boolean(results.invN1 && results.invN2 && results.invN3 && results.invN4 && results.invN5);
  return results;
}

// =============================================================================
// 7. 4-Tier Self-Generating Verified Kleene-3 Corpus (B_T, B_U, B_F)
// =============================================================================

/**
 * Synthesizes verified `(B_T, B_U, B_F)` Kleene-3 corpus entries over abstract integer optimization processes
 * and combinatorial subtraction games via `solveProcessExactBruteForce`, `solveGameMinimaxExact`,
 * and `evaluateVerificationOracle`, deduplicated by canonical alpha-normalized `FibSponge` key.
 */
export function generateVerifiedProcessCorpus({ maxHeap = 4, codec = GLOAT16_UNIFORM_252 } = {}) {
  const B_T = []; // Confirmed optimal / exact minimax solutions
  const B_U = []; // Inconclusive (horizon-cutoff minimax P9 lifting or indeterminate oracle)
  const B_F = []; // Falsified (invariant violation)
  const seenHashes = new Set();

  const registerEntry = (bucket, entry) => {
    const hashKey = `${bucket}:${entry.encoded.canonicalHash}:${entry.tag}`;
    if (seenHashes.has(hashKey)) return;
    seenHashes.add(hashKey);
    if (bucket === 'B_T') B_T.push(entry);
    else if (bucket === 'B_U') B_U.push(entry);
    else B_F.push(entry);
  };

  // Tier 1 & 2: Exact finite subtraction combinatorial games (exact P vs N vs P9 horizon cutoff)
  for (let h = 2; h <= Math.max(2, maxHeap); h++) {
    const exactDsl = `
      game TakeAway_${h} {
        solver { wPair: 26, wRecourse: 14, wExplore: 16 }
        state x = ${h} domain(0, ${h})
        max_turns ${h * 2 + 2}
        opponent optimal
        axis take linear values(1, 2)
        let nextX = x - take
        invariant legal_move: nextX >= 0
        transition x = nextX
        terminal_win: nextX == 0
      }
    `;
    const exactSpec = parseGoldenProcessDSL(exactDsl);
    const mmExact = solveGameMinimaxExact(exactSpec);
    const rootInfo = mmExact.solveState({ x: h }, h * 2 + 4);
    const exactEnc = encodeSpecToFactoredASTTokens(exactSpec, { codec });
    registerEntry(rootInfo.horizonCutoff ? 'B_U' : 'B_T', {
      tag: `TakeAway_${h}_exact`,
      spec: exactSpec,
      minimax: mmExact,
      minimaxInfo: rootInfo,
      verdict: rootInfo.status,
      capabilities: validateSpecPositiveCapabilities(exactSpec),
      encoded: exactEnc
    });

    // Horizon-truncated forward-step game (`max_turns 1`, unit step over cutoffSpan) -> P9 KLEENE3.INCONCLUSIVE -> B_U
    const cutoffSpan = h * 2 + 6;
    const cutoffDsl = `
      game StepForwardCutoff_${h} {
        solver { wPair: 26, wRecourse: 14, wExplore: 16 }
        state step = 0 domain(0, ${cutoffSpan})
        max_turns 1
        opponent optimal
        axis inc linear values(1)
        let nextStep = step + inc
        invariant legal_move: nextStep <= ${cutoffSpan}
        transition step = nextStep
        terminal_win: nextStep == ${cutoffSpan}
      }
    `;
    const cutoffSpec = parseGoldenProcessDSL(cutoffDsl);
    const mmCutoff = solveGameMinimaxExact(cutoffSpec);
    const cutoffInfo = mmCutoff.solveState({ step: 0 }, 1);
    const cutoffEnc = encodeSpecToFactoredASTTokens(cutoffSpec, { codec });
    registerEntry(cutoffInfo.horizonCutoff ? 'B_U' : 'B_T', {
      tag: `StepForwardCutoff_${h}_p9`,
      spec: cutoffSpec,
      minimax: mmCutoff,
      minimaxInfo: cutoffInfo,
      verdict: cutoffInfo.status,
      capabilities: validateSpecPositiveCapabilities(cutoffSpec),
      encoded: cutoffEnc
    });
  }

  // Tier 3 & 4: Pure Golden parametric optimization processes with exact brute-force & oracle verdict
  for (let target = 2; target <= 5; target++) {
    const okDsl = `
      process QuadraticGoldenTarget_${target} {
        solver { wShear: 10, wRecourse: 10 }
        axis a linear values(0, 1, 2, 3, 4)
        axis b linear values(0, 1, 2, 3, 4)
        let sumVal = a + b
        let err = abs(sumVal - ${target})
        invariant hard_bounds: (sumVal >= 0) and (sumVal <= 8)
        objective 55 - 8 * err
      }
    `;
    const okSpec = parseGoldenProcessDSL(okDsl);
    const bf = solveProcessExactBruteForce(okSpec);
    const bestOk = bf.bestConfirmedStates[0];
    const oracleOk = evaluateVerificationOracle(okSpec, bestOk.choices, bestOk.config, bestOk);
    registerEntry(oracleOk.verdict === KLEENE3.CONFIRMED ? 'B_T' : 'B_U', {
      tag: `QuadraticGoldenTarget_${target}_confirmed`,
      spec: okSpec,
      bruteForceBest: bestOk,
      verdict: oracleOk.verdict,
      capabilities: validateSpecPositiveCapabilities(okSpec),
      encoded: encodeSpecToFactoredASTTokens(okSpec, { codec })
    });

    // Refuted entry (`B_F`): evaluates violating config against hard invariant `a + b < 0`
    const badDsl = `
      process UnsatisfiableBound_${target} {
        solver { wShear: 10, wRecourse: 10 }
        axis a linear values(1, 2, 3)
        axis b linear values(1, 2, 3)
        invariant impossible_sum: (a + b) < 0
        objective 10 - (a - ${target}) ^ 2
      }
    `;
    const badSpec = parseGoldenProcessDSL(badDsl);
    const oracleBad = evaluateVerificationOracle(badSpec, [0, 0], { a: 1, b: 1 }, { primaryScore: 0 });
    registerEntry(oracleBad.verdict === KLEENE3.REFUTED ? 'B_F' : 'B_U', {
      tag: `UnsatisfiableBound_${target}_refuted`,
      spec: badSpec,
      bruteForceBest: null,
      verdict: oracleBad.verdict,
      capabilities: validateSpecPositiveCapabilities(badSpec),
      encoded: encodeSpecToFactoredASTTokens(badSpec, { codec })
    });
  }

  return {
    B_T,
    B_U,
    B_F,
    totalCount: B_T.length + B_U.length + B_F.length,
    uniqueHashes: seenHashes.size
  };
}
