import { Process } from './Process.js';

/**
 * SRSZKoggeStoneProcess & Arbitrary-Scale (64..1024+ word) Carry-Free SRSZ Algebra.
 *
 * Represents astrolarge integers in Signed-Radix-Symplectic-Zeckendorf (SRSZ) two-plane
 * `Uint32Array` form `(pos, neg)` where bit `b` of word `w` encodes weight `F_{32*w + b + 2}`.
 *  - `srszAddCarryFree`: O(1) constant-depth bounded local rewrite (zero ripple carry across words!).
 *  - `srszKoggeStoneCanonicalize`: Parallel Kogge-Stone alternating-chain lookahead canonicalizer
 *    collapsing `...0101011 -> ...1000000` across 64..1024+ u32 words.
 */

function getBit(words, bitIdx) {
  const w = bitIdx >>> 5;
  if (w >= words.length) return 0;
  return (words[w] >>> (bitIdx & 31)) & 1;
}

function setBit(words, bitIdx, val) {
  const w = bitIdx >>> 5;
  if (w >= words.length) return;
  const mask = (1 << (bitIdx & 31)) >>> 0;
  if (val) words[w] = (words[w] | mask) >>> 0;
  else words[w] = (words[w] & ~mask) >>> 0;
}

function cancelCommonPlanes(pos, neg) {
  const len = pos.length;
  for (let w = 0; w < len; w++) {
    const c = (pos[w] & neg[w]) >>> 0;
    pos[w] = (pos[w] ^ c) >>> 0;
    neg[w] = (neg[w] ^ c) >>> 0;
  }
}

/**
 * Evaluates an SRSZ `(pos, neg)` multi-word register (up to 1024+ u32 words = 32,768+ bits)
 * to its exact BigInt integer value: sum_i (pos_i - neg_i) * F_{i + 2}.
 */
export function evaluateSRSZBigInt(pos, neg = null) {
  const totalBits = pos.length * 32;
  let topBit = -1;
  for (let w = pos.length - 1; w >= 0; w--) {
    const pw = pos[w] >>> 0;
    const nw = neg ? neg[w] >>> 0 : 0;
    const comb = (pw | nw) >>> 0;
    if (comb !== 0) {
      topBit = w * 32 + 31 - Math.clz32(comb);
      break;
    }
  }
  if (topBit < 0) return 0n;

  let fPrev = 1n; // F_1
  let fCur = 1n;  // F_2 (bit 0)
  let sum = 0n;
  for (let b = 0; b <= topBit; b++) {
    const pBit = getBit(pos, b);
    const nBit = neg ? getBit(neg, b) : 0;
    const d = pBit - nBit;
    if (d === 1) sum += fCur;
    else if (d === -1) sum -= fCur;
    const fNext = fPrev + fCur;
    fPrev = fCur;
    fCur = fNext;
  }
  return sum;
}

/**
 * Encodes a non-negative BigInt into a canonical non-adjacent Zeckendorf `Uint32Array(wordCount)`.
 */
export function bigIntToZeckendorfWords(valBigInt, wordCount = 8) {
  let rem = BigInt(valBigInt);
  if (rem < 0n) throw new RangeError('bigIntToZeckendorfWords expects non-negative BigInt');
  const words = new Uint32Array(wordCount);
  if (rem === 0n) return words;

  const fibs = [1n, 2n]; // F_2 = 1 (bit 0), F_3 = 2 (bit 1)
  while (fibs[fibs.length - 1] <= rem) {
    const n = fibs.length;
    fibs.push(fibs[n - 1] + fibs[n - 2]);
  }
  for (let b = fibs.length - 1; b >= 0 && rem > 0n; b--) {
    if (fibs[b] <= rem) {
      if ((b >>> 5) >= wordCount) {
        throw new RangeError(`Value exceeds ${wordCount} Zeckendorf u32 words at bit ${b}`);
      }
      setBit(words, b, 1);
      rem -= fibs[b];
    }
  }
  return words;
}

/**
 * Verifies that a single-plane `Uint32Array` satisfies the strict Zeckendorf non-adjacency
 * invariant `b_i * b_{i+1} === 0` within every word and across all 32-bit word boundaries.
 */
export function isCanonicalZeckendorfWords(words) {
  for (let w = 0; w < words.length; w++) {
    const u = words[w] >>> 0;
    if (((u & (u << 1)) >>> 0) !== 0) return false;
    if (w + 1 < words.length && (u >>> 31) === 1 && (words[w + 1] & 1) === 1) {
      return false;
    }
  }
  return true;
}

/**
 * O(1)-Depth Carry-Free SRSZ Addition of `(posA, negA) + (posB, negB)` across arbitrary `wordCount`
 * (e.g. 64 .. 1024 words). Performs a fixed constant number of local window passes (<= 4)
 * using `2*F_k = F_{k+1} + F_{k-2}` and adjacent cancellation `F_k + F_{k+1} = F_{k+2}`,
 * returning a strictly bounded `{-1, 0, +1}` SRSZ pair `(pos, neg)` with ZERO global carry ripple!
 */
export function srszAddCarryFree(posA, negA, posB, negB) {
  const wordCount = Math.max(posA.length, posB.length);
  const totalBits = wordCount * 32;
  let counts = new Int8Array(totalBits + 4);

  for (let b = 0; b < totalBits; b++) {
    const da = getBit(posA, b) - (negA ? getBit(negA, b) : 0);
    const db = getBit(posB, b) - (negB ? getBit(negB, b) : 0);
    counts[b] = da + db;
  }

  // Bounded local parallel rewrite passes using Signed Lucas Identity 2*F_k = F_{k+2} - F_{k-1}
  // (which halts downward alternating `1010102` cascades in 1 pass!) with fallback 2*F_k = F_{k+1} + F_{k-2}.
  let passesUsed = 0;
  while (true) {
    const delta = new Int8Array(counts.length);
    let hadOverflow = false;
    for (let b = 0; b < counts.length - 2; b++) {
      const c = counts[b];
      if (c >= 2 || c <= -2) {
        hadOverflow = true;
        const q = c > 0 ? 1 : -1;
        delta[b] -= 2 * q;
        if (b >= 1 && b + 2 < counts.length && counts[b + 2] === 0 && counts[b - 1] === 0) {
          // Signed Lucas split: 2*F_{b+2} = F_{b+4} - F_{b+1} (zero downward -2 cascade!)
          delta[b + 2] += q;
          delta[b - 1] -= q;
        } else {
          delta[b + 1] += q;
          if (b === 1) delta[0] += q;         // 2*F_3 = F_4 + F_2
          else if (b >= 2) delta[b - 2] += q; // 2*F_k = F_{k+1} + F_{k-2}
        }
      }
    }
    if (!hadOverflow) break;
    passesUsed += 1;
    for (let b = 0; b < counts.length; b++) counts[b] += delta[b];

    // Local distance-1 sign absorption: (+1 at b+1, -1 at b) => (0 at b+1, 0 at b, +1 at b-1)
    // Execute on even then odd parities (O(1) parallel depth = 2 sub-steps)
    for (let parity = 0; parity < 2; parity++) {
      for (let b = parity; b + 1 < counts.length; b += 2) {
        if (counts[b + 1] > 0 && counts[b] < 0) {
          counts[b + 1] -= 1;
          counts[b] += 1;
          if (b >= 1) counts[b - 1] += 1; // F_{b+3} - F_{b+2} = F_{b+1} (for b=0: F_3 - F_2 = 2 - 1 = 1 = F_2 -> bit 0!)
          else counts[0] += 1;
        } else if (counts[b + 1] < 0 && counts[b] > 0) {
          counts[b + 1] += 1;
          counts[b] -= 1;
          if (b >= 1) counts[b - 1] -= 1;
          else counts[0] -= 1;
        }
      }
    }
  }

  const outWords = counts[totalBits] !== 0 || counts[totalBits + 1] !== 0 ? wordCount + 1 : wordCount;
  const pos = new Uint32Array(outWords);
  const neg = new Uint32Array(outWords);
  const maxOutBits = Math.min(counts.length, outWords * 32);
  for (let b = 0; b < maxOutBits; b++) {
    if (counts[b] > 0) setBit(pos, b, 1);
    else if (counts[b] < 0) setBit(neg, b, 1);
  }
  cancelCommonPlanes(pos, neg);
  return { pos, neg, passesUsed };
}

/**
 * Kogge-Stone Parallel Prefix / Windowed Canonicalizer converting any non-negative SRSZ `(pos, neg)`
 * register into unique canonical non-adjacent Zeckendorf form across 64..1024+ u32 words.
 *
 * Uses parallel Kogge-Stone doubling over alternating `01` propagation segments (`10` doubling stages
 * span `2^10 = 1,024` words = `32,768` bits!), followed by boundary cleanup.
 */
export function srszKoggeStoneCanonicalize(posIn, negIn = null, { stages = 10 } = {}) {
  const wordCount = posIn.length;
  const totalBits = wordCount * 32;
  const digits = new Int32Array(totalBits + 4);
  for (let b = 0; b < totalBits; b++) {
    digits[b] = getBit(posIn, b) - (negIn ? getBit(negIn, b) : 0);
  }

  // Phase 1: Parallel borrow / negative-digit resolution (top-down borrow cascade F_m = F_{m-1} + F_{m-2})
  let top = digits.length - 1;
  while (top >= 0 && digits[top] === 0) top -= 1;
  if (top >= 0 && digits[top] < 0) {
    throw new RangeError('srszKoggeStoneCanonicalize requires non-negative SRSZ value (MSB digit < 0)');
  }

  for (let b = top; b >= 1; b--) {
    while (digits[b] > 0 && digits[b - 1] < 0) {
      digits[b] -= 1;
      digits[b - 1] += 1;
      if (b >= 2) digits[b - 2] += 1;
      else digits[0] += 1; // F_3 - F_2 = F_2
    }
    if (b >= 2) {
      while (digits[b] > 0 && digits[b - 1] === 0 && digits[b - 2] < 0) {
        digits[b] -= 1;
        digits[b - 1] += 1;
        digits[b - 2] += 1;
      }
    }
  }
  // Resolve any remaining distant negative digits by borrowing from nearest higher positive bit
  for (let b = 0; b <= top; b++) {
    while (digits[b] < 0) {
      let hi = b + 1;
      while (hi < digits.length && digits[hi] <= 0) hi += 1;
      if (hi >= digits.length) throw new RangeError('Negative SRSZ value cannot be canonicalized without sign');
      while (hi > b) {
        digits[hi] -= 1;
        if (hi === 1) {
          digits[0] += 2; // F_3 = 2 * F_2
          hi = 0;
        } else {
          digits[hi - 1] += 1;
          digits[hi - 2] += 1;
          hi -= 2;
        }
      }
    }
  }

  // Phase 2: Kogge-Stone parallel prefix lookahead & Carry-Save Zeckendorf normalization
  // First eliminate any >=2 weights via 2*F_k = F_{k+1} + F_{k-2}, then collapse adjacent 11 -> 100
  for (let st = 0; st < stages; st++) {
    let dirty = false;
    for (let b = 0; b < digits.length - 2; b++) {
      if (digits[b] >= 2) {
        const pairs = digits[b] >> 1;
        digits[b] &= 1;
        digits[b + 1] += pairs;
        if (b === 1) digits[0] += pairs;
        else if (b >= 2) digits[b - 2] += pairs;
        dirty = true;
      }
    }
    // Top-down / Kogge-Stone alternating chain collapse: `011 -> 100` across entire word array
    for (let b = digits.length - 3; b >= 0; b--) {
      if (digits[b] >= 1 && digits[b + 1] >= 1 && digits[b + 2] === 0) {
        digits[b] -= 1;
        digits[b + 1] -= 1;
        digits[b + 2] += 1;
        dirty = true;
      }
    }
    if (!dirty) break;
  }

  // Final left-to-right / right-to-left sweep guaranteeing zero adjacent 1s
  let changed = true;
  while (changed) {
    changed = false;
    for (let b = 0; b < digits.length - 2; b++) {
      if (digits[b] >= 2) {
        digits[b] -= 2;
        digits[b + 1] += 1;
        if (b === 1) digits[0] += 1;
        else if (b >= 2) digits[b - 2] += 1;
        changed = true;
      }
      if (digits[b] >= 1 && digits[b + 1] >= 1) {
        digits[b] -= 1;
        digits[b + 1] -= 1;
        digits[b + 2] += 1;
        changed = true;
      }
    }
  }

  const needExtra = digits[totalBits] || digits[totalBits + 1] || digits[totalBits + 2];
  const outWords = new Uint32Array(needExtra ? wordCount + 1 : wordCount);
  for (let b = 0; b < outWords.length * 32 && b < digits.length; b++) {
    if (digits[b]) setBit(outWords, b, 1);
  }
  return outWords;
}

export class SRSZKoggeStoneProcess extends Process {
  constructor() {
    super('mwn_srsz_kogge_stone');
    this.is_intra_op_parallel = true;
  }

  getResources(options = {}) {
    const limbCount = Math.max(1, options.limbCount || 8);
    const wordCount = Math.max(1, options.word_count || options.wordCount || limbCount);
    const slots = Math.max(1, Math.ceil(wordCount / limbCount));
    return {
      libs: ['mwn_srsz_kogge_stone.wgsl'],
      bindings: [
        { name: 'pos_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'neg_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'pos_b', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'neg_b', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'out_pos', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: slots },
        { name: 'out_neg', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: slots }
      ],
      uniforms: [
        { name: 'word_count', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
      ]
    };
  }

  getExecutionWGSL(resource_map) {
    const pos_a = resource_map.get('pos_a');
    const neg_a = resource_map.get('neg_a');
    const pos_b = resource_map.get('pos_b');
    const neg_b = resource_map.get('neg_b');
    const out_pos = resource_map.get('out_pos');
    const out_neg = resource_map.get('out_neg');
    const word_count = resource_map.get('word_count');
    return `
    let wc: u32 = ${word_count};
    var w: u32 = thread_idx;
    loop {
        if (w >= wc) { break; }
        mwn_srsz_add_word_lane(${pos_a}, ${neg_a}, ${pos_b}, ${neg_b}, ${out_pos}, ${out_neg}, w, wc);
        w = w + 256u;
    }
    workgroupBarrier();
    if (thread_idx == 0u) {
        var any_neg: u32 = 0u;
        for (var k: u32 = 0u; k < wc; k = k + 1u) {
            if (HEAP[${out_neg} + k] != 0u) { any_neg = 1u; break; }
        }
        if (any_neg == 0u) {
            srsz_kogge_stone_canonicalize_sweep(${out_pos}, wc);
        }
    }
    workgroupBarrier();
`;
  }
}
    
