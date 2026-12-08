import { GoldenAST, CalculusParser } from '../engine/CalculusParser.js';
import { GoldenDorf } from '../engine/GoldenDorf.js';
import { fwhtFibonacciInt32, isPowerOfTwo } from '../deep_learning/GoldenHadamard.js';
import { FIB_I32 } from '../deep_learning/GoldenBoltzmann.js';

/**
 * Recursive Golden-AST Superduction Codec & Matched Multi-Level Fibonacci-Hadamard Block Codec.
 * Reuses GoldenAST, GoldenDorf, and GoldenHadamard without duplicating core Zeckendorf or FWHT kernels.
 */

export function fibBigInt(n) {
  const k = Number(n);
  if (k <= 0) return 0n;
  if (k <= 2) return 1n;
  let a = 1n;
  let b = 1n;
  for (let i = 3; i <= k; i++) {
    const c = a + b;
    a = b;
    b = c;
  }
  return b;
}

/**
 * Evaluates a Run-Length Encoded geometric step array `[{ value, repeats }, ...]` to an exact BigInt.
 */
export function evaluateStepsBigInt(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return 0n;
  let total = 0n;
  for (const step of steps) {
    const rep = BigInt(step.repeats ?? 1);
    if (rep === 0n) continue;
    total += rep * fibBigInt(step.value);
  }
  return total;
}

/**
 * Evaluates a GoldenAST directly to its exact BigInt algebraic magnitude.
 */
export function evaluateASTBigInt(ast) {
  if (!ast) return 0n;
  return evaluateStepsBigInt(ast.toSteps());
}

function cloneAST(ast) {
  const copy = new GoldenAST();
  for (const [k, v] of Object.entries(ast.heapMap)) {
    copy.set(Number(k), v);
  }
  return copy;
}

function indexToPath(heapIndex) {
  let idx = heapIndex | 0;
  if (idx <= 1) return '';
  const chars = [];
  while (idx > 1) {
    chars.push((idx & 1) === 1 ? 'R' : 'L');
    idx = idx >>> 1; // @pg4 CODEC_PACK: binary heap parent index
  }
  return chars.reverse().join('');
}

/**
 * Bottom-up recursive superduction over a GoldenAST.
 * Collapses split child branches up to `targetMaxDepth` (default 0 = maximal root collapse),
 * strictly preserving the exact BigInt evaluation invariant.
 */
export function superductAST(ast, { targetMaxDepth = 0 } = {}) {
  const out = cloneAST(ast);
  const indices = Object.keys(out.heapMap)
    .map((k) => parseInt(k, 10))
    .filter((idx) => idx > 1)
    .sort((a, b) => b - a);

  const parentCandidates = new Set(indices.map((idx) => idx >>> 1)); // @pg4 CODEC_PACK: parent index
  const sortedParents = Array.from(parentCandidates).sort((a, b) => b - a);

  for (const pIdx of sortedParents) {
    const depth = pIdx > 0 ? (31 - Math.clz32(pIdx | 0)) : 0; // @pg4 CODEC_PACK: exact floor log2
    if (depth >= targetMaxDepth && out.getImplicitN(pIdx) !== null) {
      out.superduct(indexToPath(pIdx));
    }
  }
  out.validate();
  return out;
}

/**
 * Compresses an arbitrary geometric RLE step waveform (or BigInt / GoldenDorf) into a
 * canonical primary GoldenAST + sparse GoldenDorf residual packet.
 * Resolves the geometric-to-algebraic superduction gap cleanly.
 */
export function compressStepsToAST(input, { subductDepth = 0 } = {}) {
  let sign = 1;
  let totalMag = 0n;

  if (typeof input === 'bigint' || typeof input === 'number') {
    const big = BigInt(input);
    sign = big < 0n ? -1 : 1;
    totalMag = big < 0n ? -big : big;
  } else if (input instanceof GoldenDorf) {
    const big = input.getBigIntValue();
    sign = big < 0n ? -1 : 1;
    totalMag = big < 0n ? -big : big;
  } else if (Array.isArray(input)) {
    const big = evaluateStepsBigInt(input);
    sign = big < 0n ? -1 : 1;
    totalMag = big < 0n ? -big : big;
  } else {
    throw new TypeError('compressStepsToAST expects RLE steps array, GoldenDorf, Number, or BigInt');
  }

  if (totalMag === 0n) {
    const emptyAst = new GoldenAST();
    return {
      sign: 1,
      totalValue: 0n,
      primaryRoot: null,
      primaryAST: emptyAst,
      matrixString: '',
      residualRoots: [],
      residualDorf: new GoldenDorf([], 1)
    };
  }

  const zeckRoots = GoldenDorf.factorIntegerToZeckendorf(totalMag);
  const primaryRoot = zeckRoots[0];
  const residualRoots = zeckRoots.slice(1);

  const primaryAST = new GoldenAST();
  primaryAST.set(1, primaryRoot);

  // Optional controlled subduction tree expansion for multi-resolution hierarchy
  let frontier = [''];
  for (let d = 0; d < subductDepth; d++) {
    const nextFrontier = [];
    for (const p of frontier) {
      if (primaryAST.subduct(p)) {
        nextFrontier.push(p + 'L', p + 'R');
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }

  const residualNomials = residualRoots.map((r) => {
    const a = new GoldenAST();
    a.set(1, r);
    return a;
  });
  const residualDorf = new GoldenDorf(residualNomials, sign);

  return {
    sign,
    totalValue: sign === 1 ? totalMag : -totalMag,
    primaryRoot,
    primaryAST,
    matrixString: primaryAST.toMatrixString(),
    residualRoots,
    residualDorf
  };
}

/**
 * Losslessly recovers a canonical GoldenDorf from a compressed AST + residual packet.
 */
export function recoverDorfFromASTPacket(packet) {
  if (!packet || (!packet.primaryRoot && packet.matrixString === '')) {
    return new GoldenDorf([], 1);
  }
  const parsedPrimary = packet.primaryAST
    ? superductAST(packet.primaryAST, { targetMaxDepth: 0 })
    : CalculusParser.parseMatrix(packet.matrixString);
  const rootN = parsedPrimary.getImplicitN(1);
  const roots = rootN !== null ? [rootN, ...(packet.residualRoots || [])] : [...(packet.residualRoots || [])];
  const reduced = GoldenDorf.reduceZeckendorf(roots);
  const nomials = reduced.map((r) => {
    const a = new GoldenAST();
    a.set(1, r);
    return a;
  });
  return new GoldenDorf(nomials, packet.sign ?? 1);
}

/**
 * Losslessly recovers geometric RLE steps from a compressed AST + residual packet.
 */
export function recoverStepsFromASTPacket(packet) {
  return recoverDorfFromASTPacket(packet).toSteps();
}

function bigIntPow(base, exp) {
  let result = 1n;
  let b = BigInt(base);
  let e = exp | 0;
  while (e > 0) {
    if ((e & 1) === 1) result *= b;
    e >>>= 1;
    if (e > 0) b *= b;
  }
  return result;
}

function roundDivBigIntToI32(numB, denB) {
  if (denB <= 0n) throw new RangeError('Integer Hadamard denominator must be positive');
  const half = denB >> 1n; // @pg4 CODEC_PACK: integer half-up rounding
  const q = numB >= 0n ? ((numB + half) / denB) : -(((-numB) + half) / denB);
  return Number(q) | 0;
}

/**
 * Matched Multi-Level Order-k Fibonacci-Hadamard Forward Transform.
 * Uses GoldenHadamard.fwhtFibonacciInt32 (2x2 butterfly [[F_{k+1}, F_k], [F_k, -F_{k+1}]]).
 * Satisfies G_N^(k)(G_N^(k)(x)) === (F_{2k+1})^(log2 N) * x.
 */
export function encodeFibonacciHadamardBlock(vec, k = 2) {
  const n = vec.length;
  if (!isPowerOfTwo(n)) {
    throw new RangeError(`encodeFibonacciHadamardBlock requires power-of-two length, got ${n}`);
  }
  const kInt = k | 0;
  const ord = kInt > 1 ? kInt : 1;
  const spectrum = new Int32Array(n);
  for (let i = 0; i < n; i++) spectrum[i] = vec[i] | 0;
  fwhtFibonacciInt32(spectrum, ord);
  const stages = 31 - Math.clz32(n >>> 0); // @pg4 CODEC_PACK: log2 of power-of-2 block size
  const oddFibScale = FIB_I32[2 * ord + 1]; // F_{k+1}^2 + F_k^2 = F_{2k+1}
  const normFactorBig = bigIntPow(oddFibScale, stages);
  const normFactor = Number(normFactorBig);
  return { spectrum, order: ord, length: n, oddFibScale, normFactor, normFactorBig };
}

/**
 * Exact Integer Inverse of encodeFibonacciHadamardBlock.
 * Applies fwhtFibonacciInt32 a second time and divides by exact integer (F_{2k+1})^(log2 N).
 */
export function decodeFibonacciHadamardBlock(encodedOrSpectrum, k = 2) {
  const spectrum = encodedOrSpectrum.spectrum ? encodedOrSpectrum.spectrum : encodedOrSpectrum;
  const rawOrd = (encodedOrSpectrum.order ?? k) | 0;
  const ord = rawOrd > 1 ? rawOrd : 1;
  const n = spectrum.length;
  if (!isPowerOfTwo(n)) {
    throw new RangeError(`decodeFibonacciHadamardBlock requires power-of-two length, got ${n}`);
  }
  const buf = new Int32Array(n);
  for (let i = 0; i < n; i++) buf[i] = spectrum[i] | 0;
  fwhtFibonacciInt32(buf, ord);

  const stages = 31 - Math.clz32(n >>> 0); // @pg4 CODEC_PACK: log2 of power-of-2 block size
  const oddFibScale = FIB_I32[2 * ord + 1];
  const denomBig = bigIntPow(oddFibScale, stages);
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = roundDivBigIntToI32(BigInt(buf[i]), denomBig);
  }
  return out;
}
    
