export const M18 = 2584;
export const RECIP_2584 = 0xCAE5D860;
export const RECIP_2584_HI = 0xCAE5;
export const RECIP_2584_LO = 0xD860;

const PASS2_NUM_16 = 323;
const PASS2_DEN_16 = 5168;

function clampInt(val, lo, hi) {
  const v = val | 0;
  if (v < lo) return lo | 0;
  if (v > hi) return hi | 0;
  return v;
}

function assertPowerOfTwo(n, minLen, fnName) {
  if (!Number.isInteger(n) || n < minLen || (n & (n - 1)) !== 0) {
    throw new RangeError(`${fnName} requires a power-of-2 length >= ${minLen}, got ${n}`);
  }
}

function log2Pow2(n) {
  return (31 - Math.clz32(n >>> 0)) | 0;
}

function popcount32(x) {
  let v = x >>> 0;
  v = (v - ((v >>> 1) & 0x55555555)) >>> 0;
  v = ((v & 0x33333333) + ((v >>> 2) & 0x33333333)) >>> 0;
  return (Math.imul(((v + (v >>> 4)) & 0x0F0F0F0F) >>> 0, 0x01010101) >>> 24) | 0;
}

export function symDiv2584(x) {
  let x0 = x | 0;
  if (x0 === -2147483648) x0 = -2147483647;
  const neg = x0 < 0;
  const a = (neg ? -x0 : x0) >>> 0;
  const aLo = a & 0xFFFF;
  const aHi = a >>> 16;
  const p0 = Math.imul(aLo, RECIP_2584_LO) >>> 0;
  const p1 = Math.imul(aLo, RECIP_2584_HI) >>> 0;
  const p2 = Math.imul(aHi, RECIP_2584_LO) >>> 0;
  const p3 = Math.imul(aHi, RECIP_2584_HI) >>> 0;
  const mid = ((p0 >>> 16) + (p1 & 0xFFFF) + (p2 & 0xFFFF)) >>> 0;
  const hi32 = (p3 + (p1 >>> 16) + (p2 >>> 16) + (mid >>> 16)) >>> 0;
  const qMag = hi32 >>> 11;
  return neg ? ((-qMag) | 0) : (qMag | 0);
}

export function symDivMod2584(x) {
  const x0 = x | 0;
  const q = symDiv2584(x0);
  const r = (x0 - Math.imul(q, M18)) | 0;
  return { q, r };
}

export function bitrev(v, bits) {
  let x = v >>> 0;
  let res = 0;
  const b = bits | 0;
  for (let i = 0; i < b; i++) {
    res = ((res << 1) | (x & 1)) >>> 0;
    x >>>= 1;
  }
  return res | 0;
}

export function sequencyToHadamardIndex(s, m = 4) {
  const u = s >>> 0;
  const gray = (u ^ (u >>> 1)) >>> 0;
  return bitrev(gray, m);
}

export function hadamardToSequencyIndex(r, m = 4) {
  let g = bitrev(r, m) >>> 0;
  g = (g ^ (g >>> 1)) >>> 0;
  g = (g ^ (g >>> 2)) >>> 0;
  g = (g ^ (g >>> 4)) >>> 0;
  g = (g ^ (g >>> 8)) >>> 0;
  g = (g ^ (g >>> 16)) >>> 0;
  return g | 0;
}

export function buildSequencyPermutation(n = 16) {
  assertPowerOfTwo(n, 2, 'buildSequencyPermutation');
  const m = log2Pow2(n);
  const seqToHad = new Int32Array(n);
  const hadToSeq = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    const r = sequencyToHadamardIndex(s, m);
    seqToHad[s] = r;
    hadToSeq[r] = s;
  }
  return { n, m, seqToHad, hadToSeq };
}

const PERM_CACHE = new Map();

function getCachedPermutation(n) {
  let perm = PERM_CACHE.get(n);
  if (!perm) {
    perm = buildSequencyPermutation(n);
    PERM_CACHE.set(n, perm);
  }
  return perm;
}

export function generateHadamardRow(r, n = 16) {
  assertPowerOfTwo(n, 2, 'generateHadamardRow');
  const row = new Int32Array(n);
  const rIdx = r >>> 0;
  for (let c = 0; c < n; c++) {
    row[c] = (popcount32((rIdx & c) >>> 0) & 1) === 0 ? 1 : -1;
  }
  return row;
}

export function countSignChanges(rowVec) {
  if (!rowVec || rowVec.length === 0) return 0;
  let changes = 0;
  let prevSign = 0;
  for (let i = 0; i < rowVec.length; i++) {
    const v = rowVec[i] | 0;
    if (v === 0) continue;
    const sign = v > 0 ? 1 : -1;
    if (prevSign !== 0 && sign !== prevSign) {
      changes = (changes + 1) | 0;
    }
    prevSign = sign;
  }
  return changes;
}

export function fwhtNatural(input) {
  const n = input ? input.length : 0;
  assertPowerOfTwo(n, 1, 'fwhtNatural');
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = input[i] | 0;
  }
  for (let len = 1; len < n; len <<= 1) {
    const span = len << 1;
    for (let i = 0; i < n; i += span) {
      for (let j = 0; j < len; j++) {
        const u = out[i + j];
        const v = out[i + j + len];
        out[i + j] = (u + v) | 0;
        out[i + j + len] = (u - v) | 0;
      }
    }
  }
  return out;
}

export function fwhtSequency(input) {
  const n = input ? input.length : 0;
  assertPowerOfTwo(n, 2, 'fwhtSequency');
  const nat = fwhtNatural(input);
  const { seqToHad } = getCachedPermutation(n);
  const seq = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    seq[s] = nat[seqToHad[s]];
  }
  return seq;
}

export function ifwhtSequency(seqVec) {
  const n = seqVec ? seqVec.length : 0;
  assertPowerOfTwo(n, 2, 'ifwhtSequency');
  const { seqToHad } = getCachedPermutation(n);
  const nat = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    nat[seqToHad[s]] = seqVec[s] | 0;
  }
  return fwhtNatural(nat);
}

export function makeSequencyMask(profile, opts = {}, n = 16) {
  assertPowerOfTwo(n, 2, 'makeSequencyMask');
  const cfg = opts || {};
  const gain = clampInt((cfg.gain ?? M18) | 0, 0, M18);
  const stopGain = clampInt((cfg.stopGain ?? 0) | 0, 0, M18);
  const kind = String(profile ?? 'LP').toUpperCase();
  const mask = new Int32Array(n);

  if (kind === 'LP' || kind === 'LOWPASS') {
    const cutoff = (cfg.cutoff ?? (n >> 2)) | 0;
    for (let s = 0; s < n; s++) {
      mask[s] = s <= cutoff ? gain : stopGain;
    }
  } else if (kind === 'HP' || kind === 'HIGHPASS') {
    const cutoff = (cfg.cutoff ?? (n >> 1)) | 0;
    for (let s = 0; s < n; s++) {
      mask[s] = s >= cutoff ? gain : stopGain;
    }
  } else if (kind === 'BP' || kind === 'BANDPASS') {
    const lowCut = (cfg.lowCut ?? 2) | 0;
    const highCut = (cfg.highCut ?? 6) | 0;
    for (let s = 0; s < n; s++) {
      mask[s] = (s >= lowCut && s <= highCut) ? gain : stopGain;
    }
  } else if (kind === 'NOTCH' || kind === 'BANDSTOP') {
    const notchBin = (cfg.notchBin ?? 4) | 0;
    const halfWidth = (cfg.halfWidth ?? 0) | 0;
    for (let s = 0; s < n; s++) {
      const diff = (s - notchBin) | 0;
      const dist = diff < 0 ? ((-diff) | 0) : diff;
      mask[s] = dist <= halfWidth ? stopGain : gain;
    }
  } else if (kind === 'ALLPASS' || kind === 'IDENTITY' || kind === 'FLAT') {
    mask.fill(gain);
  } else {
    throw new RangeError(`Unsupported sequency filter profile: ${profile}`);
  }

  return mask;
}

export function applySequencyFilterFH16(input16, mask16, remBufFwd, remBufInv, orderK = 1) {
  if (!input16 || input16.length !== 16) {
    throw new RangeError(`applySequencyFilterFH16 requires input length 16, got ${input16 ? input16.length : 0}`);
  }
  if (!mask16 || mask16.length !== 16) {
    throw new RangeError(`applySequencyFilterFH16 requires mask length 16, got ${mask16 ? mask16.length : 0}`);
  }

  const fwdRem = remBufFwd ?? new Int32Array(16);
  if (fwdRem.length < 16) {
    throw new RangeError(`applySequencyFilterFH16 requires remBufFwd length >= 16, got ${fwdRem.length}`);
  }
  const invRem = remBufInv ?? new Int32Array(16);
  if (invRem.length < 16) {
    throw new RangeError(`applySequencyFilterFH16 requires remBufInv length >= 16, got ${invRem.length}`);
  }

  const k = clampInt(orderK | 0, 1, 4);
  const cur = new Int32Array(16);
  for (let i = 0; i < 16; i++) {
    cur[i] = input16[i] | 0;
  }

  const masked = new Int32Array(16);

  for (let pass = 0; pass < k; pass++) {
    const seq = fwhtSequency(cur);
    for (let s = 0; s < 16; s++) {
      const acc = (Math.imul(seq[s], mask16[s] | 0) + (fwdRem[s] | 0)) | 0;
      const q1 = symDiv2584(acc);
      fwdRem[s] = (acc - Math.imul(q1, M18)) | 0;
      masked[s] = q1;
    }

    const yRaw = ifwhtSequency(masked);
    for (let i = 0; i < 16; i++) {
      const acc2 = (Math.imul(yRaw[i], PASS2_NUM_16) + (invRem[i] | 0)) | 0;
      const q2Double = symDiv2584(acc2);
      const q2 = (q2Double < 0 ? -((-q2Double) >>> 1) : (q2Double >>> 1)) | 0;
      invRem[i] = (acc2 - Math.imul(q2, PASS2_DEN_16)) | 0;
      cur[i] = q2;
    }
  }

  return cur;
}

export function applySequencyFilterGN(input, mask, remBufFwd, remBufInv, orderK = 1) {
  const n = input ? input.length : 0;
  assertPowerOfTwo(n, 2, 'applySequencyFilterGN');
  if (!mask || mask.length !== n) {
    throw new RangeError(`applySequencyFilterGN requires mask length ${n}, got ${mask ? mask.length : 0}`);
  }

  if (n === 16) {
    return applySequencyFilterFH16(input, mask, remBufFwd, remBufInv, orderK);
  }

  const fwdRem = remBufFwd ?? new Int32Array(n);
  if (fwdRem.length < n) {
    throw new RangeError(`applySequencyFilterGN requires remBufFwd length >= ${n}, got ${fwdRem.length}`);
  }
  const invRem = remBufInv ?? new Int32Array(n);
  if (invRem.length < n) {
    throw new RangeError(`applySequencyFilterGN requires remBufInv length >= ${n}, got ${invRem.length}`);
  }

  const k = clampInt(orderK | 0, 1, 4);
  const m = log2Pow2(n);
  const cur = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    cur[i] = input[i] | 0;
  }

  const masked = new Int32Array(n);

  for (let pass = 0; pass < k; pass++) {
    const seq = fwhtSequency(cur);
    for (let s = 0; s < n; s++) {
      const acc = (Math.imul(seq[s], mask[s] | 0) + (fwdRem[s] | 0)) | 0;
      const q1 = symDiv2584(acc);
      fwdRem[s] = (acc - Math.imul(q1, M18)) | 0;
      masked[s] = q1;
    }

    const yRaw = ifwhtSequency(masked);
    for (let i = 0; i < n; i++) {
      const acc2 = ((yRaw[i] | 0) + (invRem[i] | 0)) | 0;
      const neg = acc2 < 0;
      const mag = (neg ? -acc2 : acc2) >>> 0;
      const qMag = mag >>> m;
      const q2 = neg ? ((-qMag) | 0) : (qMag | 0);
      invRem[i] = (acc2 - Math.imul(q2, n)) | 0;
      cur[i] = q2;
    }
  }

  return cur;
}

export function createSequencyFilterState(n = 16) {
  assertPowerOfTwo(n, 2, 'createSequencyFilterState');
  return {
    n,
    remBufFwd: new Int32Array(n),
    remBufInv: new Int32Array(n),
  };
}

export function encodeSequencyOrderK(signal, orderK = 1, mask = null, state = null) {
  const n = signal ? signal.length : 0;
  assertPowerOfTwo(n, 2, 'encodeSequencyOrderK');
  const k = clampInt(orderK | 0, 1, 4);
  const st = state ?? createSequencyFilterState(n);
  if (st.remBufFwd.length < n || st.remBufInv.length < n) {
    throw new RangeError(`encodeSequencyOrderK state buffers must have length >= ${n}`);
  }

  let effMask = mask;
  if (effMask == null) {
    effMask = new Int32Array(n);
    effMask.fill(M18);
  } else if (effMask.length !== n) {
    throw new RangeError(`encodeSequencyOrderK requires mask length ${n}, got ${effMask.length}`);
  }

  let cur = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    cur[i] = signal[i] | 0;
  }

  if (k > 1) {
    cur = applySequencyFilterGN(cur, effMask, st.remBufFwd, st.remBufInv, (k - 1) | 0);
  }

  const seq = fwhtSequency(cur);
  const coeffs = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    const acc = (Math.imul(seq[s], effMask[s] | 0) + (st.remBufFwd[s] | 0)) | 0;
    const q1 = symDiv2584(acc);
    st.remBufFwd[s] = (acc - Math.imul(q1, M18)) | 0;
    coeffs[s] = q1;
  }

  return { coeffs, orderK: k, n, state: st };
}

export function decodeSequencyOrderK(coeffs, orderK = 1, mask = null, state = null) {
  const n = coeffs ? coeffs.length : 0;
  assertPowerOfTwo(n, 2, 'decodeSequencyOrderK');
  if (mask != null && mask.length !== n) {
    throw new RangeError(`decodeSequencyOrderK requires mask length ${n}, got ${mask.length}`);
  }

  const k = clampInt(orderK | 0, 1, 4);
  const st = state ?? createSequencyFilterState(n);
  if (st.remBufInv.length < n) {
    throw new RangeError(`decodeSequencyOrderK state remBufInv must have length >= ${n}`);
  }

  const yRaw = ifwhtSequency(coeffs);
  const signal = new Int32Array(n);

  if (n === 16) {
    for (let i = 0; i < 16; i++) {
      const acc2 = (Math.imul(yRaw[i], PASS2_NUM_16) + (st.remBufInv[i] | 0)) | 0;
      const q2Double = symDiv2584(acc2);
      const q2 = (q2Double < 0 ? -((-q2Double) >>> 1) : (q2Double >>> 1)) | 0;
      st.remBufInv[i] = (acc2 - Math.imul(q2, PASS2_DEN_16)) | 0;
      signal[i] = q2;
    }
  } else {
    const m = log2Pow2(n);
    for (let i = 0; i < n; i++) {
      const acc2 = ((yRaw[i] | 0) + (st.remBufInv[i] | 0)) | 0;
      const neg = acc2 < 0;
      const mag = (neg ? -acc2 : acc2) >>> 0;
      const qMag = mag >>> m;
      const q2 = neg ? ((-qMag) | 0) : (qMag | 0);
      st.remBufInv[i] = (acc2 - Math.imul(q2, n)) | 0;
      signal[i] = q2;
    }
  }

  return { signal, orderK: k, n, state: st };
}
