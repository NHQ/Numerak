/**
 * Canonical Universal Fibonacci `11`-Sync Entropy Stream Encoder & Parallel-Ready Decoder.
 *
 * Every integer v >= 0 maps to m = v + 1 >= 1 (or signed integers via zigzag mapping),
 * decomposed into non-adjacent Zeckendorf sum m = sum_{j in S} F_j (j >= 2).
 * Bits for F_2 .. F_{k_max} are emitted LSB-first followed immediately by a terminating `1` bit,
 * forming an unambiguous `11` sync delimiter that never occurs inside any codeword body.
 */

const FIB_U53 = (() => {
  const f = [0, 1, 1]; // F_0, F_1, F_2 = 1
  while (f[f.length - 1] < Number.MAX_SAFE_INTEGER / 2) {
    f.push(f[f.length - 1] + f[f.length - 2]);
  }
  return f;
})();

export function zigzagEncode(n) {
  const v = Math.trunc(n);
  return v >= 0 ? v * 2 : -v * 2 - 1;
}

export function zigzagDecode(u) {
  const v = Math.trunc(u);
  return (v & 1) === 0 ? v / 2 : -(v + 1) / 2;
}

/**
 * Encodes a positive integer m >= 1 into an array of {0, 1} bits ending in [..., 1, 1].
 */
export function encodeFibonacciCodewordBits(m) {
  const target = Math.trunc(m);
  if (!(target >= 1)) {
    throw new RangeError(`encodeFibonacciCodewordBits requires m >= 1, got ${m}`);
  }
  let hi = 2;
  while (hi + 1 < FIB_U53.length && FIB_U53[hi + 1] <= target) {
    hi += 1;
  }
  const len = hi - 1; // indices 2..hi => (hi - 1) payload bits + 1 terminator bit
  const bits = new Uint8Array(len + 1);
  let rem = target;
  for (let idx = hi; idx >= 2; idx--) {
    if (FIB_U53[idx] <= rem) {
      bits[idx - 2] = 1;
      rem -= FIB_U53[idx];
    }
  }
  bits[len] = 1; // Terminating sync bit -> creates canonical '11' suffix
  return bits;
}

/**
 * Packs an array of integers into LSB-first Uint32Array words using canonical Fibonacci `11` coding.
 * Also returns exact `bitOffsets` per symbol for O(1) GPU lane parallel decoding.
 */
export function encodeFibonacciStream(values, { signed = false } = {}) {
  const symbolCount = values.length;
  const bitOffsets = new Uint32Array(symbolCount);
  const allBits = [];

  for (let s = 0; s < symbolCount; s++) {
    bitOffsets[s] = allBits.length;
    const raw = values[s];
    const nonNeg = signed ? zigzagEncode(raw) : Math.trunc(raw);
    if (nonNeg < 0) {
      throw new RangeError(`Unsigned Fibonacci stream received negative value ${raw}; pass { signed: true }`);
    }
    const cw = encodeFibonacciCodewordBits(nonNeg + 1);
    for (let i = 0; i < cw.length; i++) allBits.push(cw[i]);
  }

  const bitLength = allBits.length;
  const wordCount = Math.max(1, Math.ceil(bitLength / 32));
  const words = new Uint32Array(wordCount);
  for (let b = 0; b < bitLength; b++) {
    if (allBits[b]) {
      words[b >>> 5] |= (1 << (b & 31)) >>> 0;
    }
  }

  return { words, bitLength, symbolCount, bitOffsets, signed };
}

/**
 * Scans a packed LSB-first u32 bitstream to locate all `11` codeword end boundaries
 * and reconstructs the start bit offset of every codeword.
 * Handles `11` pairs straddling bit 31 of word w and bit 0 of word w+1 cleanly.
 */
export function findSyncBoundaries(words, bitLength) {
  const startOffsets = [];
  const endOffsets = [];
  let curStart = 0;
  let prevBit = 0;

  for (let b = 0; b < bitLength; b++) {
    const bit = (words[b >>> 5] >>> (b & 31)) & 1;
    if (bit === 1 && prevBit === 1) {
      startOffsets.push(curStart);
      endOffsets.push(b + 1);
      curStart = b + 1;
      prevBit = 0;
    } else {
      prevBit = bit;
    }
  }
  return { startOffsets: new Uint32Array(startOffsets), endOffsets: new Uint32Array(endOffsets) };
}

/**
 * Decodes a single `11`-delimited Fibonacci codeword starting at `startBit`.
 */
export function decodeFibonacciCodewordAt(words, startBit, maxBits) {
  let acc = 0;
  let prevBit = 0;
  let fibIdx = 2;
  let b = startBit >>> 0;

  while (b < maxBits) {
    const bit = (words[b >>> 5] >>> (b & 31)) & 1;
    if (bit === 1 && prevBit === 1) {
      return { value: acc - 1, nextBit: b + 1 };
    }
    if (bit === 1) {
      acc += FIB_U53[fibIdx];
    }
    prevBit = bit;
    fibIdx += 1;
    b += 1;
  }
  throw new Error(`Unterminated Fibonacci codeword starting at bit ${startBit}`);
}

/**
 * Sequential stream decoder over packed Uint32Array words.
 */
export function decodeFibonacciStream(words, symbolCount, { signed = false, bitLength = words.length * 32 } = {}) {
  const out = new Int32Array(symbolCount);
  let bitPos = 0;
  for (let s = 0; s < symbolCount; s++) {
    const { value, nextBit } = decodeFibonacciCodewordAt(words, bitPos, bitLength);
    out[s] = signed ? zigzagDecode(value) : value;
    bitPos = nextBit;
  }
  return out;
}

/**
 * Parallel-lane CPU reference decoder matching mwn_fibonacci_entropy_decode.wgsl.
 * Each symbol index `lane` decodes independently from `bitOffsets[lane]` in O(1) depth.
 */
export function decodeFibonacciLanesParallel(words, bitOffsets, symbolCount, { signed = false, bitLength = words.length * 32 } = {}) {
  const out = new Int32Array(symbolCount);
  for (let lane = 0; lane < symbolCount; lane++) {
    const { value } = decodeFibonacciCodewordAt(words, bitOffsets[lane], bitLength);
    out[lane] = signed ? zigzagDecode(value) : value;
  }
  return out;
}

export const encodeStream = encodeFibonacciStream;
export const decodeStream = decodeFibonacciStream;
    
