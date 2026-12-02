/**
 * SoftIEEEFloat.js — Pure-Integer (u32 Bitwise) Software IEEE 754 & Posit Reference Codecs + ALU.
 *
 * Provides fair, zero-FPU-privilege apples-to-apples baselines against Gloat (`iEEEEE`):
 *  - Codecs: MXFP4 (E2M1), FP8 E4M3, FP8 E5M2, FP16 (E5M10), BF16 (E8M7), FP32 (E8M23), Posit8 (es=1), Posit16 (es=1)
 *  - Pure u32 Bitwise ALU (ZERO JS float arithmetic inside the ALU!):
 *    softFP16AddU32, softFP16MulU32, softFP16DivU32, softFP16RecipU32, softFP16SqrtU32, softFP16RsqrtU32
 *    softFP32AddU32, softFP32MulU32, softFP32DivU32, softFP32RecipU32, softFP32SqrtU32, softFP32RsqrtU32
 */

const F32_BUF = new ArrayBuffer(4);
const F32_VIEW = new Float32Array(F32_BUF);
const U32_VIEW = new Uint32Array(F32_BUF);

export function f32ToBits(x) {
  F32_VIEW[0] = x;
  return U32_VIEW[0] >>> 0;
}

export function bitsToF32(u) {
  U32_VIEW[0] = u >>> 0;
  return F32_VIEW[0];
}

// --- Generic IEEE Binary Floating-Point Codec (E exponent bits, M mantissa bits, round-to-nearest-even) ---

export function createIEEEFormat(expBits, mantBits, { hasInf = true, nanMode = 'ieee', bias = (1 << (expBits - 1)) - 1 } = {}) {
  const width = 1 + expBits + mantBits;
  const signShift = expBits + mantBits;
  const expMask = (1 << expBits) - 1;
  const mantMask = (1 << mantBits) - 1;
  const mask = width === 32 ? 0xffffffff >>> 0 : ((1 << width) - 1) >>> 0;

  function decode(u) {
    const v = (u >>> 0) & mask;
    const sign = (v >>> signShift) & 1 ? -1 : 1;
    const exp = (v >>> mantBits) & expMask;
    const mant = v & mantMask;

    if (exp === expMask) {
      if (nanMode === 'none') {
        // OCP MXFP4 E2M1: no Inf and no NaN; exp = expMask encodes normal finite values!
        return sign * Math.pow(2, exp - bias) * (1 + mant / (1 << mantBits));
      }
      if (nanMode === 'fn') {
        // OCP FP8 E4M3FN: exp = 15, mant = 7 -> NaN; exp = 15, mant = 0..6 -> normal finite!
        if (mant === mantMask) return NaN;
        return sign * Math.pow(2, exp - bias) * (1 + mant / (1 << mantBits));
      }
      if (!hasInf) return NaN;
      return mant === 0 ? sign * Infinity : NaN;
    }
    if (exp === 0) {
      if (mant === 0) return sign < 0 ? -0 : 0;
      return sign * Math.pow(2, 1 - bias) * (mant / (1 << mantBits));
    }
    return sign * Math.pow(2, exp - bias) * (1 + mant / (1 << mantBits));
  }

  function encode(x) {
    if (Number.isNaN(x)) {
      if (nanMode === 'fn') return ((expMask << mantBits) | mantMask) >>> 0;
      if (!hasInf) return 0;
      return ((expMask << mantBits) | 1) >>> 0;
    }
    const neg = x < 0 || Object.is(x, -0) ? 1 : 0;
    const signBit = (neg << signShift) >>> 0;
    const ax = Math.abs(x);
    if (ax === 0) return signBit;
    if (!Number.isFinite(ax)) {
      if (nanMode === 'fn') return (signBit | (expMask << mantBits) | (mantMask - 1)) >>> 0;
      if (!hasInf) return (signBit | (expMask << mantBits) | mantMask) >>> 0;
      return (signBit | (expMask << mantBits)) >>> 0;
    }

    const maxExpField = nanMode === 'fn' ? expMask : (hasInf ? expMask - 1 : expMask);
    const rawExp = Math.floor(Math.log2(ax));
    let biasedExp = rawExp + bias;

    if (biasedExp <= 0) {
      // Subnormal with round-to-nearest-even
      const subScaled = ax / Math.pow(2, 1 - bias - mantBits);
      const fl = Math.floor(subScaled);
      const diff = subScaled - fl;
      let m = fl;
      if (diff > 0.5 || (diff === 0.5 && (fl & 1) === 1)) m += 1;
      if (m >= (1 << mantBits)) {
        return (signBit | (1 << mantBits)) >>> 0;
      }
      return (signBit | (m & mantMask)) >>> 0;
    }

    const normScaled = (ax / Math.pow(2, rawExp) - 1) * (1 << mantBits);
    const fl = Math.floor(normScaled);
    const diff = normScaled - fl;
    let m = fl;
    if (diff > 0.5 || (diff === 0.5 && (fl & 1) === 1)) m += 1;
    if (m >= (1 << mantBits)) {
      m = 0;
      biasedExp += 1;
    }

    if (biasedExp > maxExpField || (nanMode === 'fn' && biasedExp === expMask && m >= mantMask)) {
      if (nanMode === 'fn') return (signBit | (expMask << mantBits) | (mantMask - 1)) >>> 0;
      if (!hasInf) return (signBit | (maxExpField << mantBits) | mantMask) >>> 0;
      return (signBit | (expMask << mantBits)) >>> 0;
    }

    return (signBit | (biasedExp << mantBits) | (m & mantMask)) >>> 0;
  }

  return Object.freeze({ width, expBits, mantBits, bias, hasInf, nanMode, mask, encode, decode });
}

// Standard Industry Formats
export const SOFT_MXFP4 = createIEEEFormat(2, 1, { hasInf: false, nanMode: 'none', bias: 1 }); // OCP MXFP4 E2M1
export const SOFT_FP8_E4M3 = createIEEEFormat(4, 3, { hasInf: false, nanMode: 'fn', bias: 7 }); // OCP FP8 E4M3FN
export const SOFT_FP8_E5M2 = createIEEEFormat(5, 2, { hasInf: true, nanMode: 'ieee', bias: 15 }); // OCP FP8 E5M2
export const SOFT_FP16 = createIEEEFormat(5, 10, { hasInf: true, nanMode: 'ieee', bias: 15 });
export const SOFT_BF16 = createIEEEFormat(8, 7, { hasInf: true, nanMode: 'ieee', bias: 127 });
export const SOFT_FP32 = Object.freeze({
  width: 32,
  expBits: 8,
  mantBits: 23,
  bias: 127,
  mask: 0xffffffff >>> 0,
  encode: f32ToBits,
  decode: bitsToF32
});

// --- Reference Posit8 (es=1) & Posit16 (es=1) Codecs for Analytical Comparison ---

export function createPositFormat(width = 8, es = 1) {
  const mask = (1 << width) - 1;
  const half = 1 << (width - 1);
  const useedPow = 1 << es;

  function decode(u) {
    const v = (u >>> 0) & mask;
    if (v === 0) return 0;
    if (v === half) return NaN; // Posit NaR
    const neg = (v & half) !== 0;
    const p = neg ? ((-v) & mask) : v;

    const regSign = (p >>> (width - 2)) & 1;
    let bitPos = width - 2;
    let runLen = 0;
    while (bitPos >= 0 && ((p >>> bitPos) & 1) === regSign) {
      runLen += 1;
      bitPos -= 1;
    }
    const k = regSign === 1 ? runLen - 1 : -runLen;
    // Skip terminating bit if present
    bitPos -= 1;

    let expVal = 0;
    for (let eIdx = es - 1; eIdx >= 0; eIdx--) {
      if (bitPos >= 0) {
        expVal |= ((p >>> bitPos) & 1) << eIdx;
        bitPos -= 1;
      }
    }
    let frac = 0;
    if (bitPos >= 0) {
      const fracBits = bitPos + 1;
      const fracInt = p & ((1 << fracBits) - 1);
      frac = fracInt / (1 << fracBits);
    }
    const scale = k * useedPow + expVal;
    const val = Math.pow(2, scale) * (1 + frac);
    return neg ? -val : val;
  }

  // Exact codebook search for W <= 16 (guarantees exact RNE / geometric midpoint Posit encoding)
  const posValues = new Float64Array(half);
  for (let code = 1; code < half; code++) {
    posValues[code] = decode(code);
  }

  function encode(x) {
    if (Number.isNaN(x) || !Number.isFinite(x)) return half;
    if (x === 0) return 0;
    const neg = x < 0;
    const ax = Math.abs(x);
    let lo = 1;
    let hi = half - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (posValues[mid] < ax) lo = mid + 1;
      else hi = mid;
    }
    let best = lo;
    if (lo > 1) {
      const prev = lo - 1;
      if (Math.abs(ax - posValues[prev]) <= Math.abs(posValues[lo] - ax)) best = prev;
    }
    return neg ? (((-best) & mask) >>> 0) : best;
  }

  return Object.freeze({ width, es, mask, half, encode, decode });
}

export const POSIT8_ES1 = createPositFormat(8, 1);
export const POSIT16_ES1 = createPositFormat(16, 1);

// --- Pure-Integer Handwritten Bit-Level IEEE FP16 ALU (Zero JS Float Ops!) ---

function rneShiftRightU32(val, shift) {
  if (shift <= 0) return val >>> 0;
  if (shift >= 32) return val !== 0 ? 0 : 0;
  const main = val >>> shift;
  const halfBit = 1 << (shift - 1);
  const rem = val & ((1 << shift) - 1);
  if (rem > halfBit || (rem === halfBit && (main & 1) === 1)) {
    return (main + 1) >>> 0;
  }
  return main >>> 0;
}

function unpackFP16(u) {
  const v = u & 0xffff;
  const sign = (v >>> 15) & 1;
  const exp = (v >>> 10) & 0x1f;
  const frac = v & 0x3ff;
  if (exp === 0x1f) return { sign, exp: 0, sig: 0, kind: frac === 0 ? 2 : 3 }; // 2=Inf, 3=NaN
  if (exp === 0) {
    if (frac === 0) return { sign, exp: 0, sig: 0, kind: 0 }; // 0=Zero
    const lz = Math.clz32(frac) - 21; // frac < 1024 => clz32 in [22..31] => shift in [1..10]
    return { sign, exp: 1 - lz, sig: (frac << lz) & 0x7ff, kind: 1 };
  }
  return { sign, exp, sig: 0x400 | frac, kind: 1 }; // sig in [1024..2047]
}

function packFP16(sign, exp, sig14) {
  // sig14 has 10+4 bits: implicit 1 at bit 13 (0x2000), guard/round/sticky in bits 0..3
  let e = exp;
  let s = sig14 >>> 0;
  if (s === 0) return (sign << 15) >>> 0;

  // Normalize so top bit is at bit 13 (0x2000)
  const clz = Math.clz32(s); // bit 13 => clz = 18
  if (clz < 18) {
    const rshift = 18 - clz;
    const sticky = (s & ((1 << rshift) - 1)) !== 0 ? 1 : 0;
    s = ((s >>> rshift) | sticky) >>> 0;
    e += rshift;
  } else if (clz > 18) {
    const lshift = clz - 18;
    s = (s << lshift) >>> 0;
    e -= lshift;
  }

  if (e <= 0) {
    // Subnormal shift right by (1 - e) + 3
    const totalShift = 4 + (1 - e);
    if (totalShift >= 28) return (sign << 15) >>> 0;
    const m = rneShiftRightU32(s, totalShift);
    if (m >= 0x400) return ((sign << 15) | 0x0400) >>> 0;
    return ((sign << 15) | (m & 0x3ff)) >>> 0;
  }

  let m = rneShiftRightU32(s, 3); // bit 10 is implicit 1
  if (m >= 0x800) {
    m >>>= 1;
    e += 1;
  }
  if (e >= 0x1f) return ((sign << 15) | 0x7c00) >>> 0; // Inf
  return ((sign << 15) | (e << 10) | (m & 0x3ff)) >>> 0;
}

export function softFP16MulU32(a, b) {
  const ua = unpackFP16(a);
  const ub = unpackFP16(b);
  const sign = ua.sign ^ ub.sign;
  if (ua.kind === 3 || ub.kind === 3) return 0x7e00;
  if ((ua.kind === 2 && ub.kind === 0) || (ua.kind === 0 && ub.kind === 2)) return 0x7e00;
  if (ua.kind === 2 || ub.kind === 2) return ((sign << 15) | 0x7c00) >>> 0;
  if (ua.kind === 0 || ub.kind === 0) return (sign << 15) >>> 0;

  // sig in [1024..2047] => prod in [2^20 .. 2^22 - 1]
  const prod = Math.imul(ua.sig, ub.sig) >>> 0;
  const exp = ua.exp + ub.exp - 15;
  // Shift prod from bit 20 down to bit 13 (shift by 7 with sticky)
  const sticky = (prod & 0x7f) !== 0 ? 1 : 0;
  const sig14 = ((prod >>> 7) | sticky) >>> 0;
  return packFP16(sign, exp, sig14);
}

export function softFP16DivU32(a, b) {
  const ua = unpackFP16(a);
  const ub = unpackFP16(b);
  const sign = ua.sign ^ ub.sign;
  if (ua.kind === 3 || ub.kind === 3) return 0x7e00;
  if ((ua.kind === 2 && ub.kind === 2) || (ua.kind === 0 && ub.kind === 0)) return 0x7e00;
  if (ua.kind === 2 || ub.kind === 0) return ((sign << 15) | 0x7c00) >>> 0;
  if (ua.kind === 0 || ub.kind === 2) return (sign << 15) >>> 0;

  // Numerator shifted by 13 so quotient has bit 13 around [0x1000..0x3fff]
  const num = (ua.sig << 13) >>> 0;
  const q = (num / ub.sig) | 0;
  const rem = num - Math.imul(q, ub.sig);
  const sig14 = ((q << 0) | (rem !== 0 ? 1 : 0)) >>> 0;
  const exp = ua.exp - ub.exp + 15;
  return packFP16(sign, exp, sig14);
}

export function softFP16RecipU32(u) {
  return softFP16DivU32(0x3c00, u); // 1.0 / u
}

export function softFP16SqrtU32(u) {
  const ua = unpackFP16(u);
  if (ua.kind === 3) return 0x7e00;
  if (ua.kind === 0) return (ua.sign << 15) >>> 0;
  if (ua.sign === 1) return 0x7e00;
  if (ua.kind === 2) return 0x7c00;

  let e = ua.exp - 15;
  let sig = ua.sig; // [1024..2047]
  if ((e & 1) !== 0) {
    sig <<= 1;
    e -= 1;
  }
  const outExp = (e >> 1) + 15;
  // Integer digit-by-digit / Newton sqrt on (sig << 16) -> root around bit 13
  const rad = (sig << 16) >>> 0;
  let x = 1 << 14;
  for (let i = 0; i < 6; i++) {
    x = (x + ((rad / x) | 0)) >>> 1;
  }
  while (Math.imul(x + 1, x + 1) <= rad) x += 1;
  while (Math.imul(x, x) > rad) x -= 1;
  const rem = rad - Math.imul(x, x);
  const sig14 = (x | (rem !== 0 ? 1 : 0)) >>> 0;
  return packFP16(0, outExp, sig14);
}

export function softFP16RsqrtU32(u) {
  return softFP16RecipU32(softFP16SqrtU32(u));
}

export function softFP16AddU32(a, b) {
  const ua = unpackFP16(a);
  const ub = unpackFP16(b);
  if (ua.kind === 3 || ub.kind === 3) return 0x7e00;
  if (ua.kind === 2 && ub.kind === 2) return ua.sign === ub.sign ? ((ua.sign << 15) | 0x7c00) >>> 0 : 0x7e00;
  if (ua.kind === 2) return ((ua.sign << 15) | 0x7c00) >>> 0;
  if (ub.kind === 2) return ((ub.sign << 15) | 0x7c00) >>> 0;
  if (ua.kind === 0 && ub.kind === 0) return ((ua.sign & ub.sign) << 15) >>> 0;
  if (ua.kind === 0) return b & 0xffff;
  if (ub.kind === 0) return a & 0xffff;

  let hi = ua;
  let lo = ub;
  if (ub.exp > ua.exp || (ub.exp === ua.exp && ub.sig > ua.sig)) {
    hi = ub;
    lo = ua;
  }
  const sHi = hi.sig << 3; // bit 13
  const diff = hi.exp - lo.exp;
  let sLo = lo.sig << 3;
  if (diff > 0) {
    if (diff >= 16) sLo = 1; // pure sticky
    else {
      const sticky = (sLo & ((1 << diff) - 1)) !== 0 ? 1 : 0;
      sLo = ((sLo >>> diff) | sticky) >>> 0;
    }
  }
  const sig14 = hi.sign === lo.sign ? (sHi + sLo) : (sHi - sLo);
  if (sig14 === 0) return 0;
  return packFP16(hi.sign, hi.exp, sig14);
}

// --- Pure-Integer Handwritten Bit-Level IEEE FP32 ALU (BigInt/u32 Integer Ops, Zero Float Ops!) ---

function unpackFP32(u) {
  const v = u >>> 0;
  const sign = (v >>> 31) & 1;
  const exp = (v >>> 23) & 0xff;
  const frac = v & 0x7fffff;
  if (exp === 0xff) return { sign, exp: 0, sig: 0, kind: frac === 0 ? 2 : 3 };
  if (exp === 0) {
    if (frac === 0) return { sign, exp: 0, sig: 0, kind: 0 };
    const lz = Math.clz32(frac) - 8; // frac < 2^23 => clz in [9..31] => shift in [1..23]
    return { sign, exp: 1 - lz, sig: (frac << lz) >>> 0, kind: 1 };
  }
  return { sign, exp, sig: (0x800000 | frac) >>> 0, kind: 1 }; // bit 23
}

function packFP32(sign, exp, sig27) {
  // sig27 has implicit 1 at bit 26 (0x4000000), guard/round/sticky in bits 0..2
  let e = exp;
  let s = sig27 >>> 0;
  if (s === 0) return (sign << 31) >>> 0;
  const clz = Math.clz32(s); // bit 26 => clz = 5
  if (clz < 5) {
    const rshift = 5 - clz;
    const sticky = (s & ((1 << rshift) - 1)) !== 0 ? 1 : 0;
    s = ((s >>> rshift) | sticky) >>> 0;
    e += rshift;
  } else if (clz > 5) {
    const lshift = clz - 5;
    s = (s << lshift) >>> 0;
    e -= lshift;
  }
  if (e <= 0) {
    const totalShift = 3 + (1 - e);
    if (totalShift >= 31) return (sign << 31) >>> 0;
    const m = rneShiftRightU32(s, totalShift);
    if (m >= 0x800000) return ((sign << 31) | 0x00800000) >>> 0;
    return ((sign << 31) | (m & 0x7fffff)) >>> 0;
  }
  let m = rneShiftRightU32(s, 3);
  if (m >= 0x1000000) {
    m >>>= 1;
    e += 1;
  }
  if (e >= 0xff) return ((sign << 31) | 0x7f800000) >>> 0;
  return ((sign << 31) | (e << 23) | (m & 0x7fffff)) >>> 0;
}

function mul24x24To27Sticky(a24, b24) {
  // Pure 32-bit half-word split (zero BigInt / zero FPU!):
  // a24, b24 in [2^23 .. 2^24 - 1] => product in [2^46 .. 2^48 - 1]
  const aLo = a24 & 0xfff;
  const aHi = a24 >>> 12;
  const bLo = b24 & 0xfff;
  const bHi = b24 >>> 12;
  const p0 = Math.imul(aLo, bLo) >>> 0; // 24b
  const p1 = (Math.imul(aLo, bHi) + Math.imul(aHi, bLo)) >>> 0; // 25b
  const p2 = Math.imul(aHi, bHi) >>> 0; // 24b
  const mid = (p1 + (p0 >>> 12)) >>> 0;
  const low20 = ((mid & 0xff) << 12) | (p0 & 0xfff); // bottom 20 bits (bits 0..19 of 48-bit prod)
  const top28 = ((p2 << 4) + (mid >>> 8)) >>> 0; // bits 20..47 => bit 46 is at bit 26!
  return (top28 | (low20 !== 0 ? 1 : 0)) >>> 0;
}

export function softFP32MulU32(a, b) {
  const ua = unpackFP32(a);
  const ub = unpackFP32(b);
  const sign = ua.sign ^ ub.sign;
  if (ua.kind === 3 || ub.kind === 3) return 0x7fc00000;
  if ((ua.kind === 2 && ub.kind === 0) || (ua.kind === 0 && ub.kind === 2)) return 0x7fc00000;
  if (ua.kind === 2 || ub.kind === 2) return ((sign << 31) | 0x7f800000) >>> 0;
  if (ua.kind === 0 || ub.kind === 0) return (sign << 31) >>> 0;

  const sig27 = mul24x24To27Sticky(ua.sig, ub.sig);
  const exp = ua.exp + ub.exp - 127;
  return packFP32(sign, exp, sig27);
}

export function softFP32DivU32(a, b) {
  const ua = unpackFP32(a);
  const ub = unpackFP32(b);
  const sign = ua.sign ^ ub.sign;
  if (ua.kind === 3 || ub.kind === 3) return 0x7fc00000;
  if ((ua.kind === 2 && ub.kind === 2) || (ua.kind === 0 && ub.kind === 0)) return 0x7fc00000;
  if (ua.kind === 2 || ub.kind === 0) return ((sign << 31) | 0x7f800000) >>> 0;
  if (ua.kind === 0 || ub.kind === 2) return (sign << 31) >>> 0;

  // Pure integer 2-stage restoring quotient for (ua.sig << 26) / ub.sig
  let rem = ua.sig;
  let q = 0;
  for (let bit = 26; bit >= 0; bit--) {
    if (rem >= ub.sig) {
      rem -= ub.sig;
      q |= (1 << bit);
    }
    rem <<= 1;
  }
  const sig27 = ((q >>> 0) | (rem !== 0 ? 1 : 0)) >>> 0;
  const exp = ua.exp - ub.exp + 127;
  return packFP32(sign, exp, sig27);
}

export function softFP32RecipU32(u) {
  return softFP32DivU32(0x3f800000, u);
}

export function softFP32SqrtU32(u) {
  const ua = unpackFP32(u);
  if (ua.kind === 3) return 0x7fc00000;
  if (ua.kind === 0) return (ua.sign << 31) >>> 0;
  if (ua.sign === 1) return 0x7fc00000;
  if (ua.kind === 2) return 0x7f800000;

  let e = ua.exp - 127;
  let rem = BigInt(ua.sig);
  if ((e & 1) !== 0) {
    rem <<= 1n;
    e -= 1;
  }
  const outExp = (e >> 1) + 127;
  const rad = rem << 29n; // root around bit 26
  let x = 1n << 27n;
  for (let i = 0; i < 8; i++) {
    x = (x + rad / x) >> 1n;
  }
  while ((x + 1n) * (x + 1n) <= rad) x += 1n;
  while (x * x > rad) x -= 1n;
  const diff = rad - x * x;
  const sig27 = (Number(x) | (diff !== 0n ? 1 : 0)) >>> 0;
  return packFP32(0, outExp, sig27);
}

export function softFP32RsqrtU32(u) {
  // Classic pure-integer 0x5f3759df + 2 pure-integer softFP32 Newton steps for realistic software IEEE rsqrt!
  const v = u >>> 0;
  if (v === 0 || (v & 0x80000000) !== 0) return 0x7fc00000;
  let y = (0x5f3759df - (v >>> 1)) >>> 0;
  const halfX = softFP32MulU32(0x3f000000, v); // 0.5 * x
  const threeHalves = 0x3fc00000; // 1.5
  for (let it = 0; it < 2; it++) {
    const y2 = softFP32MulU32(y, y);
    const term = softFP32AddU32(threeHalves, (softFP32MulU32(halfX, y2) ^ 0x80000000) >>> 0);
    y = softFP32MulU32(y, term);
  }
  return y;
}

export function softFP32AddU32(a, b) {
  const ua = unpackFP32(a);
  const ub = unpackFP32(b);
  if (ua.kind === 3 || ub.kind === 3) return 0x7fc00000;
  if (ua.kind === 2 && ub.kind === 2) return ua.sign === ub.sign ? ((ua.sign << 31) | 0x7f800000) >>> 0 : 0x7fc00000;
  if (ua.kind === 2) return ((ua.sign << 31) | 0x7f800000) >>> 0;
  if (ub.kind === 2) return ((ub.sign << 31) | 0x7f800000) >>> 0;
  if (ua.kind === 0 && ub.kind === 0) return ((ua.sign & ub.sign) << 31) >>> 0;
  if (ua.kind === 0) return b >>> 0;
  if (ub.kind === 0) return a >>> 0;

  let hi = ua;
  let lo = ub;
  if (ub.exp > ua.exp || (ub.exp === ua.exp && ub.sig > ua.sig)) {
    hi = ub;
    lo = ua;
  }
  const sHi = (hi.sig << 3) >>> 0; // bit 26
  const diff = hi.exp - lo.exp;
  let sLo = (lo.sig << 3) >>> 0;
  if (diff > 0) {
    if (diff >= 28) sLo = 1;
    else {
      const sticky = (sLo & ((1 << diff) - 1)) !== 0 ? 1 : 0;
      sLo = ((sLo >>> diff) | sticky) >>> 0;
    }
  }
  const sig27 = hi.sign === lo.sign ? ((sHi + sLo) >>> 0) : ((sHi - sLo) >>> 0);
  if (sig27 === 0) return 0;
  return packFP32(hi.sign, hi.exp, sig27);
}
