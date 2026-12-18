/**
 * Pure-Integer Golden Weyl PRNG, Fibonacci Sigmoid Fractions, and Extended Binary
 * Golay (24, 12, d = 8) Error-Correcting Code Primitives (Zero External Dependencies).
 *
 * Shared across `core-math`, `codec`, `crypto`, and `deep_learning` without pulling
 * neural network architectures into core mathematics or cryptographic distributions.
 */

/**
 * Exact 32-bit signed Fibonacci table F_0 .. F_45 (F_45 = 1,134,903,170 < 2^31 - 1).
 */
export const FIB_I32 = (() => {
  const f = new Int32Array(46);
  f[0] = 0;
  f[1] = 1;
  for (let i = 2; i < 46; i++) f[i] = (f[i - 1] + f[i - 2]) | 0;
  return f;
})();

/**
 * Pure 32-bit Integer Golden Weyl PRNG.
 * Uses 0x9E3779B9 = floor(2^32 / phi) for maximal equidistribution on Z / 2^32 Z.
 * Zero floating-point operations. Deterministic simulation PRNG (for cryptographic
 * secret generation, use `goldenRandomBytes` / `GoldenCSPRNG` from `crypto/GoldenRandom.js`).
 */
export class GoldenIntRNG {
  constructor(seed = 1) {
    this.state = (seed | 0) || 1;
  }

  nextU32() {
    this.state = (this.state + 0x9E3779B9) | 0;
    let z = this.state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  }

  nextMod(modulus) {
    return this.nextU32() % (modulus >>> 0);
  }
}

/**
 * Pure-integer Golden Sigmoid rational fraction:
 *   sigma_phi(k) = F_{M + k} / (F_M + F_{M + k}),  with anchor M = 20 (F_20 = 6765).
 */
export function goldenSigmoidFraction(actInt, scaleDiv = FIB_I32[13]) {
  const M = 20;
  const div = scaleDiv > 0 ? (scaleDiv | 0) : 1;
  let k = (actInt / div) | 0;
  if (k > 20) k = 20;
  if (k < -19) k = -19;
  const numer = FIB_I32[M + k];
  const denom = (FIB_I32[M] + numer) | 0;
  return { numer, denom, stepK: k };
}

/**
 * Stochastic binary draw from the pure-integer Golden Sigmoid using `GoldenIntRNG`.
 */
export function goldenSigmoidSample(actInt, scaleDiv, rng) {
  const { numer, denom } = goldenSigmoidFraction(actInt, scaleDiv);
  if (numer <= 0) return 0;
  if (numer >= denom) return 1;
  return rng.nextMod(denom) < (numer >>> 0) ? 1 : 0;
}

export const GOLAY_CODE_LENGTH = 24;
export const GOLAY_MESSAGE_BITS = 12;

// Canonical 12x12 Paley / Icosahedral parity rows for Extended Binary Golay (24, 12, d=8)
export const GOLAY_PARITY_ROWS = new Uint16Array([
  0b110111000101,
  0b101110001011,
  0b011100010111,
  0b111000101101,
  0b110001011011,
  0b100010110111,
  0b000101101111,
  0b001011011101,
  0b010110111001,
  0b101101110001,
  0b011011100011,
  0b111111111110
]);

// Precomputed 12 public columns of P (`mulP(1 << i)`) — fixed public constants
export const GOLAY_PARITY_COLS = (() => {
  const cols = new Uint16Array(12);
  for (let i = 0; i < 12; i++) {
    let col = 0;
    for (let r = 0; r < 12; r++) {
      if ((GOLAY_PARITY_ROWS[r] >>> i) & 1) col |= (1 << r);
    }
    cols[i] = col;
  }
  return cols;
})();

export function popcount32(x) {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

/**
 * Encodes a 12-bit integer message (`0..4095`) into a 24-bit systematic Extended Golay integer `(msg << 12) | parity`.
 */
export function encodeGolay24Word(msg12) {
  const m = msg12 & 0xFFF;
  let parity = 0;
  for (let r = 0; r < 12; r++) {
    const bit = popcount32(m & GOLAY_PARITY_ROWS[r]) & 1;
    parity |= (bit << r);
  }
  return (m << 12) | parity;
}

/**
 * Computes the 12-bit parity-check syndrome `S = H * rx^T (mod 2)` of a 24-bit word.
 */
export function computeGolay24Syndrome(word24) {
  const mRx = (word24 >>> 12) & 0xFFF;
  const pRx = word24 & 0xFFF;
  let syn = 0;
  for (let r = 0; r < 12; r++) {
    const expected = popcount32(mRx & GOLAY_PARITY_ROWS[r]) & 1;
    const actual = (pRx >>> r) & 1;
    if (expected ^ actual) syn |= (1 << r);
  }
  return syn;
}

export const SYNDROME_TO_ERROR = (() => {
  const lut = new Int32Array(4096).fill(-1);
  lut[0] = 0;
  for (let i = 0; i < 24; i++) {
    const e1 = 1 << i;
    lut[computeGolay24Syndrome(e1)] = e1;
    for (let j = i + 1; j < 24; j++) {
      const e2 = e1 | (1 << j);
      lut[computeGolay24Syndrome(e2)] = e2;
      for (let k = j + 1; k < 24; k++) {
        const e3 = e2 | (1 << k);
        lut[computeGolay24Syndrome(e3)] = e3;
      }
    }
  }
  return lut;
})();

export function golayWordToBits(word24) {
  const bits = new Uint8Array(24);
  for (let i = 0; i < 24; i++) {
    bits[i] = (word24 >>> (23 - i)) & 1;
  }
  return bits;
}

export function bitsToGolayWord(bits24) {
  let word = 0;
  for (let i = 0; i < 24; i++) {
    if (bits24[i] > 0) word |= (1 << (23 - i));
  }
  return word;
}

function golayMulP(vec12) {
  let out = 0;
  for (let r = 0; r < 12; r++) {
    out |= (popcount32(vec12 & GOLAY_PARITY_ROWS[r]) & 1) << r;
  }
  return out;
}

function golayMulPT(vec12) {
  let out = 0;
  for (let r = 0; r < 12; r++) {
    const mask = -((vec12 >>> r) & 1);
    out ^= (GOLAY_PARITY_ROWS[r] & mask);
  }
  return out & 0xfff;
}

/**
 * Branchless Constant-Time Algebraic Extended Binary Golay-[24, 12, d=8] Decoder.
 * Zero lookup tables, zero secret-dependent memory accesses, zero secret-dependent branches.
 * Since P * P^T === I_12 (mod 2), all <= 3-bit error patterns are recovered in fixed constant time.
 */
export function decodeGolay24ConstTime(rxWord) {
  const w24 = rxWord & 0xffffff;
  const mRx = (w24 >>> 12) & 0xfff;
  const pRx = w24 & 0xfff;
  const s1 = pRx ^ golayMulP(mRx);
  const s2 = golayMulPT(s1);

  let errM = 0;
  let errP = 0;
  let found = 0;

  // Case 1: w(e_m) == 0, w(e_p) <= 3  <=>  w(s1) <= 3
  {
    const cond = ((popcount32(s1) - 4) >>> 31) & 1;
    const take = cond & (found ^ 1);
    const mask = -take;
    errM = (errM & ~mask) | (0 & mask);
    errP = (errP & ~mask) | (s1 & mask);
    found |= take;
  }

  // Case 2: w(e_m) == 1 (at bit i), w(e_p) <= 2  <=>  w(s1 ^ col_i(P)) <= 2
  for (let i = 0; i < 12; i++) {
    const remP = s1 ^ GOLAY_PARITY_COLS[i];
    const cond = ((popcount32(remP) - 3) >>> 31) & 1;
    const take = cond & (found ^ 1);
    const mask = -take;
    errM = (errM & ~mask) | ((1 << i) & mask);
    errP = (errP & ~mask) | (remP & mask);
    found |= take;
  }

  // Case 3: w(e_p) == 0, w(e_m) <= 3  <=>  w(s2) <= 3
  {
    const cond = ((popcount32(s2) - 4) >>> 31) & 1;
    const take = cond & (found ^ 1);
    const mask = -take;
    errM = (errM & ~mask) | (s2 & mask);
    errP = (errP & ~mask) | (0 & mask);
    found |= take;
  }

  // Case 4: w(e_p) == 1 (at bit r), w(e_m) <= 2  <=>  w(s2 ^ row_r(P)) <= 2
  for (let r = 0; r < 12; r++) {
    const remM = s2 ^ GOLAY_PARITY_ROWS[r];
    const cond = ((popcount32(remM) - 3) >>> 31) & 1;
    const take = cond & (found ^ 1);
    const mask = -take;
    errM = (errM & ~mask) | (remM & mask);
    errP = (errP & ~mask) | ((1 << r) & mask);
    found |= take;
  }

  const foundMask = -found;
  const errMask = ((((errM & 0xfff) << 12) | (errP & 0xfff)) & foundMask) >>> 0;
  const fixed = (w24 ^ errMask) & 0xffffff;
  return {
    ok: found === 1,
    word: fixed,
    msg12: (fixed >>> 12) & 0xfff,
    errMask,
    errorsCorrected: popcount32(errMask)
  };
}

/**
 * Builds a codebook of balanced weight-12 Golay dodecads (`12` ones, `12` zeros) with maximal
 * pairwise Hamming distance (`d = 12` for `numClasses <= 16`, `d >= 8` up to `2,576` classes).
 */
export function createGolayClassCodebook(numClasses = 16) {
  const dodecadMsgs = [];
  for (let m = 1; m < 4096; m++) {
    if (popcount32(encodeGolay24Word(m)) === 12) {
      dodecadMsgs.push(m);
    }
  }

  const classMessages = [dodecadMsgs[0]];
  const classWords = [encodeGolay24Word(dodecadMsgs[0])];

  const greedyLimit = Math.min(numClasses, 64);
  for (let c = 1; c < greedyLimit; c++) {
    let bestMsg = dodecadMsgs[c];
    let bestMinDist = -1;
    for (let idx = 0; idx < dodecadMsgs.length; idx++) {
      const candMsg = dodecadMsgs[idx];
      const candWord = encodeGolay24Word(candMsg);
      let minDist = 24;
      for (let p = 0; p < classWords.length; p++) {
        const d = popcount32(candWord ^ classWords[p]);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestMsg = candMsg;
      }
    }
    classMessages.push(bestMsg);
    classWords.push(encodeGolay24Word(bestMsg));
  }

  if (numClasses > greedyLimit) {
    const used = new Set(classMessages);
    for (const m of dodecadMsgs) {
      if (classMessages.length >= numClasses) break;
      if (!used.has(m)) {
        used.add(m);
        classMessages.push(m);
        classWords.push(encodeGolay24Word(m));
      }
    }
  }

  const msgToClass = new Map();
  const classCodeBits = new Array(numClasses);
  for (let c = 0; c < numClasses; c++) {
    msgToClass.set(classMessages[c], c);
    classCodeBits[c] = golayWordToBits(classWords[c]);
  }

  let minPairwiseDistance = 24;
  for (let a = 0; a < numClasses; a++) {
    for (let b = a + 1; b < numClasses; b++) {
      const dist = popcount32(classWords[a] ^ classWords[b]);
      if (dist < minPairwiseDistance) minPairwiseDistance = dist;
    }
  }

  return {
    numClasses,
    totalDodecads: dodecadMsgs.length,
    minPairwiseDistance,
    classMessages,
    classWords,
    classCodeBits,
    encodeClass(classId) {
      return classCodeBits[classId];
    },
    decodeBits(bits24) {
      const rxWord = bitsToGolayWord(bits24);
      const syndrome = computeGolay24Syndrome(rxWord);
      const errorMask = SYNDROME_TO_ERROR[syndrome];
      if (errorMask < 0) {
        return {
          ok: false,
          status: 'UNCORRECTABLE',
          syndrome,
          errorsCorrected: -1,
          correctedWord: rxWord,
          correctedBits: new Uint8Array(bits24),
          msg12: -1,
          classId: -1
        };
      }
      const correctedWord = rxWord ^ errorMask;
      const errorsCorrected = popcount32(errorMask);
      const msg12 = (correctedWord >>> 12) & 0xFFF;
      const classId = msgToClass.has(msg12) ? msgToClass.get(msg12) : -1;
      return {
        ok: classId >= 0,
        status: classId < 0 ? 'UNREGISTERED' : (errorsCorrected === 0 ? 'EXACT' : 'CORRECTED'),
        syndrome,
        errorsCorrected,
        errorMask,
        correctedWord,
        correctedBits: golayWordToBits(correctedWord),
        msg12,
        classId
      };
    }
  };
}

/**
 * Canonical pairwise-coprime Cassini-Rotor moduli `[47, 25, 13, 89, 233]`
 * (`L_8=47`, `5^2=25`, `F_7=13`, `F_11=89`, `F_13=233`) with joint Pisano period `800,800`.
 */
export const CASSINI_ROTOR_MODULI = Object.freeze([47, 25, 13, 89, 233]);
export const CASSINI_ROTOR_LCM_PERIOD = 800800;
export const CASSINI_ROTOR_R_LCM_PERIOD = 400400;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

/**
 * Pure-u32 Isomorphic RFC 6234 SHA-256 hex digest (zero `node:crypto` dependency).
 */
export function sha256Hex(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : new TextEncoder().encode(String(input));
  const bitLen = BigInt(bytes.length) * 8n;
  const totalLen = ((bytes.length + 9 + 63) >>> 6) << 6;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(totalLen - 8, Number((bitLen >> 32n) & 0xffffffffn) >>> 0, false);
  dv.setUint32(totalLen - 4, Number(bitLen & 0xffffffffn) >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < totalLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => (v >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

export function isPowerOfTwo(n) {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

/**
 * In-place Fast Walsh-Hadamard Transform over a 32-bit signed integer vector `Int32Array`.
 */
export function fwhtInt32(vec) {
  const n = vec.length;
  if (!isPowerOfTwo(n)) {
    throw new Error(`fwhtInt32 requires a power-of-two vector length, got ${n}`);
  }
  for (let len = 1; len < n; len <<= 1) {
    const step = len << 1;
    for (let i = 0; i < n; i += step) {
      for (let j = 0; j < len; j++) {
        const u = vec[i + j];
        const v = vec[i + len + j];
        vec[i + j] = (u + v) | 0;
        vec[i + len + j] = (u - v) | 0;
      }
    }
  }
  return vec;
}

/**
 * Exact In-Place Integer Fibonacci-Hadamard Transform of order `k >= 1`:
 *   2x2 Butterfly: `G_2^(k) = [[F_{k+1}, F_k], [F_k, -F_{k+1}]]`.
 */
export function fwhtFibonacciInt32(vec, k = 2) {
  const n = vec.length;
  if (!isPowerOfTwo(n)) {
    throw new Error(`fwhtFibonacciInt32 requires a power-of-two vector length, got ${n}`);
  }
  const ord = Math.max(1, k | 0);
  if (ord === 1) return fwhtInt32(vec);

  const a = FIB_I32[ord + 1];
  const b = FIB_I32[ord];
  for (let len = 1; len < n; len <<= 1) {
    const step = len << 1;
    for (let i = 0; i < n; i += step) {
      for (let j = 0; j < len; j++) {
        const u = vec[i + j];
        const v = vec[i + len + j];
        vec[i + j] = (Math.imul(a, u) + Math.imul(b, v)) | 0;
        vec[i + len + j] = (Math.imul(b, u) - Math.imul(a, v)) | 0;
      }
    }
  }
  return vec;
}
