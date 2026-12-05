import { PHI, INV_PHI, LOG_PHI, CONSTANT_C, glog, gexp, fastParabolicGLog } from './GoldenLogBridge.js';

export { PHI, INV_PHI, LOG_PHI, CONSTANT_C };

export const PHI_INV2 = 1 - INV_PHI;

export const ERR_RECURSIVE_GTOWER_FORBIDDEN = 'ERR_RECURSIVE_GTOWER_FORBIDDEN';

export const LENS_ALPHA_MODES = Object.freeze({
  UNIT_OCTAVE: 0,
  PARABOLIC_BRIDGE: 1,
  SUPER_OCTAVE_LOCK: 2,
  BOTANICAL_COLLAR_PINCH: 3,
  UPROB8_BEER_LAMBERT: 4,
  GOLDEN_BELL_ENVELOPE: 5,
});

function bigIntSqrt(n) {
  if (n < 0n) {
    throw new RangeError('bigIntSqrt requires a non-negative BigInt');
  }
  if (n < 2n) {
    return n;
  }
  const bitLen = n.toString(2).length;
  let x = 1n << BigInt((bitLen + 1) >> 1);
  for (;;) {
    const next = (x + n / x) >> 1n;
    if (next >= x) {
      return x;
    }
    x = next;
  }
}

const PHI_Q128 = ((1n << 128n) + bigIntSqrt(5n << 256n)) >> 1n;

function ldexp(x, exp) {
  if (x === 0 || !Number.isFinite(x) || exp === 0) {
    return x;
  }
  let result = x;
  let e = exp;
  while (e > 1023) {
    result *= 2 ** 1023;
    e -= 1023;
    if (!Number.isFinite(result)) {
      return result;
    }
  }
  while (e < -1022) {
    result *= 2 ** -1022;
    e += 1022;
    if (result === 0) {
      return result;
    }
  }
  return result * Math.pow(2, e);
}

function fixedQ160BigIntToFloat64(valQ128) {
  if (valQ128 === 0n) {
    return 0;
  }
  const negative = valQ128 < 0n;
  const absVal = negative ? -valQ128 : valQ128;
  const bitLen = absVal.toString(2).length;

  let scaled;
  if (bitLen <= 53) {
    scaled = ldexp(Number(absVal), -160);
  } else {
    const shift = bitLen - 53;
    const shiftBig = BigInt(shift);
    let mantissa = absVal >> shiftBig;
    const half = 1n << (shiftBig - 1n);
    const rem = absVal & ((1n << shiftBig) - 1n);
    if (rem > half || (rem === half && (mantissa & 1n) === 1n)) {
      mantissa += 1n;
    }
    scaled = ldexp(Number(mantissa), shift - 160);
  }

  return negative ? -scaled : scaled;
}

function clampU8(value) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value);
  if (rounded <= 0) {
    return 0;
  }
  if (rounded >= 255) {
    return 255;
  }
  return rounded;
}

export function assertNonRecursiveLensByte(byte) {
  if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
    throw new RangeError(`Lens header byte must be an integer in 0..255, received ${String(byte)}`);
  }
  if ((byte & 0x80) !== 0) {
    const err = new RangeError(
      `${ERR_RECURSIVE_GTOWER_FORBIDDEN}: Lens header byte 0x${byte.toString(16).padStart(2, '0')} violates non-recursive bit-7 guard`
    );
    err.code = ERR_RECURSIVE_GTOWER_FORBIDDEN;
    throw err;
  }
  return byte;
}

export function packGloatLensHeader({
  p_bits = 4,
  alpha_mode = 0,
  beta_invert = 0,
  wordWidth = 16,
} = {}) {
  if (!Number.isInteger(wordWidth) || wordWidth < 2) {
    throw new RangeError(`wordWidth must be an integer >= 2, received ${String(wordWidth)}`);
  }
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 7) {
    throw new RangeError(`p_bits must be an integer in [0, 7], received ${String(p_bits)}`);
  }
  if (p_bits > wordWidth - 2) {
    throw new RangeError(`p_bits (${p_bits}) must satisfy p_bits <= wordWidth - 2 (${wordWidth - 2})`);
  }
  if (!Number.isInteger(alpha_mode) || alpha_mode < 0 || alpha_mode > 7) {
    throw new RangeError(`alpha_mode must be an integer in [0, 7], received ${String(alpha_mode)}`);
  }
  if (beta_invert !== 0 && beta_invert !== 1 && beta_invert !== false && beta_invert !== true) {
    throw new RangeError(`beta_invert must be in {0, 1, false, true}, received ${String(beta_invert)}`);
  }
  const byte = ((beta_invert ? 1 : 0) << 6) | ((alpha_mode & 0x07) << 3) | (p_bits & 0x07);
  return assertNonRecursiveLensByte(byte);
}

export function unpackGloatLensHeader(byte) {
  const validByte = assertNonRecursiveLensByte(byte);
  const p_bits = validByte & 0x07;
  return {
    p_bits,
    P: 1 << p_bits,
    alpha_mode: (validByte >> 3) & 0x07,
    beta_invert: (validByte >> 6) & 0x01,
    non_recursive_guard: 0,
    raw: validByte,
  };
}

export function invertGloatRingWord(word, wordWidth = 16) {
  if (wordWidth !== 8 && wordWidth !== 16 && wordWidth !== 32) {
    throw new RangeError(`wordWidth must be one of {8, 16, 32}, received ${String(wordWidth)}`);
  }
  if (!Number.isInteger(word)) {
    throw new TypeError(`word must be an integer, received ${String(word)}`);
  }
  if (wordWidth === 32) {
    return (0x80000000 - (word >>> 0)) >>> 0;
  }
  const mask = (1 << wordWidth) - 1;
  const nar = 1 << (wordWidth - 1);
  return ((nar - (word & mask)) & mask) >>> 0;
}

export function evalRegularCollarBranch(m, p_bits = 4) {
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 30) {
    throw new RangeError(`p_bits must be an integer in [0, 30], received ${String(p_bits)}`);
  }
  const P = 1 << p_bits;
  const t = m / P;
  const value = INV_PHI + t * PHI_INV2;
  const derivative = PHI_INV2;
  const secondDerivative = 0;
  const density = P / derivative;
  return {
    value,
    derivative,
    secondDerivative,
    density,
    t,
    P,
    beta_invert: 0,
  };
}

export function evalInvertedCollarBranch(m, p_bits = 4) {
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 30) {
    throw new RangeError(`p_bits must be an integer in [0, 30], received ${String(p_bits)}`);
  }
  const P = 1 << p_bits;
  const t = m / P;
  const denom = 1 + (1 - t) * INV_PHI;
  const value = PHI / denom;
  const denom2 = denom * denom;
  const derivative = 1 / denom2;
  const secondDerivative = (2 * INV_PHI) / (denom2 * denom);
  const density = P * denom2;
  return {
    value,
    derivative,
    secondDerivative,
    density,
    t,
    P,
    beta_invert: 1,
  };
}

export function evalDualDensityCollar(z, p_bits = 4) {
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 30) {
    throw new RangeError(`p_bits must be an integer in [0, 30], received ${String(p_bits)}`);
  }
  const P = 1 << p_bits;
  if (z <= 0) {
    const t = Math.max(0, Math.min(1, 1 + z));
    return {
      ...evalRegularCollarBranch(t * P, p_bits),
      z,
      regime: 'sub_horizon_root',
    };
  }
  const t = Math.max(0, Math.min(1, z));
  return {
    ...evalInvertedCollarBranch(t * P, p_bits),
    z,
    regime: 'supra_horizon_shoot',
  };
}

export function verifyC1CollarSeam(p_bits = 4) {
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 30) {
    throw new RangeError(`p_bits must be an integer in [0, 30], received ${String(p_bits)}`);
  }
  const P = 1 << p_bits;
  const reg = evalRegularCollarBranch(P, p_bits);
  const inv = evalInvertedCollarBranch(0, p_bits);
  const expectedPeakDensity = P * PHI * PHI;
  const valueError = Math.max(Math.abs(reg.value - 1), Math.abs(inv.value - 1));
  const slopeError = Math.max(Math.abs(reg.derivative - PHI_INV2), Math.abs(inv.derivative - PHI_INV2));
  const densityError = Math.max(
    Math.abs(reg.density - expectedPeakDensity),
    Math.abs(inv.density - expectedPeakDensity),
    Math.abs(reg.density - inv.density)
  );
  return {
    p_bits,
    P,
    valueReg: reg.value,
    valueInv: inv.value,
    valueError,
    slopeReg: reg.derivative,
    slopeInv: inv.derivative,
    expectedSlope: PHI_INV2,
    slopeError,
    densityReg: reg.density,
    densityInv: inv.density,
    expectedPeakDensity,
    densityError,
    secondDerivJump: inv.secondDerivative - reg.secondDerivative,
    isC0: valueError <= 1e-15,
    isC1: valueError <= 1e-15 && slopeError <= 1e-15 && densityError <= 1e-12,
  };
}

export function createTwoBinSRSZAccumulator(maxExponent = 64) {
  if (!Number.isInteger(maxExponent) || maxExponent < 0) {
    throw new RangeError(`maxExponent must be a non-negative integer, received ${String(maxExponent)}`);
  }
  return {
    maxExponent,
    offset: maxExponent + 2,
    bins: new BigInt64Array(2 * maxExponent + 6),
    sampleCount: 0,
  };
}

export function accumulateGloatTwoBin(
  acc,
  { sign = 1, exponent = 0, mantissa = 0, p_bits = 4 } = {}
) {
  if (!acc || !(acc.bins instanceof BigInt64Array)) {
    throw new TypeError('acc must be an SRSZ accumulator with a BigInt64Array bins buffer');
  }
  if (!Number.isInteger(exponent) || exponent < -acc.maxExponent || exponent > acc.maxExponent) {
    throw new RangeError(
      `exponent (${String(exponent)}) must be an integer within [-${acc.maxExponent}, ${acc.maxExponent}]`
    );
  }
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 31) {
    throw new RangeError(`p_bits must be an integer in [0, 31], received ${String(p_bits)}`);
  }
  if (sign !== -1 && sign !== 0 && sign !== 1) {
    throw new RangeError(`sign must be in {-1, 0, 1}, received ${String(sign)}`);
  }
  if (!Number.isInteger(mantissa) || mantissa < 0) {
    throw new RangeError(`mantissa must be a non-negative integer, received ${String(mantissa)}`);
  }
  const s = BigInt(sign);
  const idx = acc.offset + exponent;
  acc.bins[idx] += s * (1n << 32n);
  acc.bins[idx - 1] += s * (BigInt(mantissa) << BigInt(32 - p_bits));
  acc.sampleCount += 1;
  return acc;
}

export function applySubUnitMirrorShift(
  acc,
  { sign = 1, exponent = 1, mantissa = 0, p_bits = 4 } = {}
) {
  if (!Number.isInteger(exponent)) {
    throw new RangeError(`exponent must be an integer, received ${String(exponent)}`);
  }
  const mirroredExponent = exponent === 0 ? 0 : -Math.abs(exponent);
  return accumulateGloatTwoBin(acc, {
    sign,
    exponent: mirroredExponent,
    mantissa,
    p_bits,
  });
}

export function canonicalizeSRSZBins(acc) {
  if (!acc || !(acc.bins instanceof BigInt64Array)) {
    throw new TypeError('acc must be an SRSZ accumulator with a BigInt64Array bins buffer');
  }
  const { bins, offset } = acc;
  let a = 0n;
  let b = 0n;
  let nonZeroBins = 0;

  // Upward pure-BigInt Fibonacci recurrence from k = 0: phi^k = c0 + c1 * phi
  let c0 = 1n;
  let c1 = 0n;
  for (let i = offset; i < bins.length; i++) {
    const w = bins[i];
    if (w !== 0n) {
      a += w * c0;
      b += w * c1;
      nonZeroBins += 1;
    }
    const nextC0 = c1;
    c1 = c0 + c1;
    c0 = nextC0;
  }

  // Downward pure-BigInt Fibonacci recurrence from k = -1: phi^k = c0 + c1 * phi
  c0 = -1n;
  c1 = 1n;
  for (let i = offset - 1; i >= 0; i--) {
    const w = bins[i];
    if (w !== 0n) {
      a += w * c0;
      b += w * c1;
      nonZeroBins += 1;
    }
    const nextC0 = c1 - c0;
    c1 = c0;
    c0 = nextC0;
  }

  const valQ128 = (a << 128n) + b * PHI_Q128;
  const floatValue = fixedQ160BigIntToFloat64(valQ128);

  return {
    a,
    b,
    scaleShift: 32,
    floatValue,
    nonZeroBins,
    sampleCount: acc.sampleCount,
  };
}

export function repackAccumulatorToGloat(acc, p_bits = 4) {
  if (!Number.isInteger(p_bits) || p_bits < 0 || p_bits > 30) {
    throw new RangeError(`p_bits must be an integer in [0, 30], received ${String(p_bits)}`);
  }
  const canon = canonicalizeSRSZBins(acc);
  const v = canon.floatValue;
  if (v === 0) {
    return {
      sign: 0,
      exponent: 0,
      mantissa: 0,
      p_bits,
      floatValue: 0,
      a: canon.a,
      b: canon.b,
    };
  }
  const sign = v < 0 ? -1 : 1;
  const av = Math.abs(v);
  let exponent = Math.floor(Math.log(av) / LOG_PHI);
  if (av >= Math.pow(PHI, exponent + 1)) {
    exponent += 1;
  } else if (av < Math.pow(PHI, exponent)) {
    exponent -= 1;
  }
  const P = 1 << p_bits;
  const base = Math.pow(PHI, exponent);
  const mantissa = Math.max(0, Math.min(P - 1, Math.round(((av - base) / (base * INV_PHI)) * P)));
  return {
    sign,
    exponent,
    mantissa,
    p_bits,
    floatValue: v,
    a: canon.a,
    b: canon.b,
  };
}

export function pack4xUProb8(b0 = 0, b1 = 0, b2 = 0, b3 = 0) {
  const c0 = clampU8(b0);
  const c1 = clampU8(b1);
  const c2 = clampU8(b2);
  const c3 = clampU8(b3);
  return (c0 | (c1 << 8) | (c2 << 16) | (c3 << 24)) >>> 0;
}

export function unpack4xUProb8(word) {
  const w = word >>> 0;
  return [w & 0xFF, (w >>> 8) & 0xFF, (w >>> 16) & 0xFF, (w >>> 24) & 0xFF];
}

export function swarUProb8BeerLambertStep(a, b) {
  const u = a >>> 0;
  const v = b >>> 0;
  const lo = ((u & 0x7F7F7F7F) + (v & 0x7F7F7F7F)) >>> 0;
  const hiU = (u & 0x80808080) >>> 0;
  const hiV = (v & 0x80808080) >>> 0;
  const loCarry = (lo & 0x80808080) >>> 0;
  const ovf = ((hiU & hiV) | ((hiU | hiV) & loCarry)) >>> 0;
  const satMask = (ovf | ((ovf - (ovf >>> 7)) >>> 0)) >>> 0;
  const rawSum = (lo ^ hiU ^ hiV) >>> 0;
  return (rawSum | satMask) >>> 0;
}

export function swarUGloat8InvertAnisotropic(word) {
  return (~(word >>> 0)) >>> 0;
}

export function evalGoldenBellSwar4({
  omega = 3.0,
  alpha = 0.25,
  delta = 1.0,
  phase = 0.0,
  distances = [0.0, 0.5, 1.0, 1.5],
} = {}) {
  const safeAlpha = Number.isFinite(alpha) && alpha > 0 ? alpha : 0;
  const safeOmega = Number.isFinite(omega) ? omega : 3.0;
  const safeDelta = Number.isFinite(delta) ? delta : 1.0;
  const safePhase = Number.isFinite(phase) ? phase : 0.0;
  const twoPi = 2 * Math.PI;
  const lanes = new Array(4);
  const envelopes = new Array(4);

  for (let i = 0; i < 4; i++) {
    const rawDist = distances && i < distances.length ? distances[i] : i * 0.5;
    const d = Number.isFinite(rawDist) ? Math.abs(rawDist) : i * 0.5;
    const decay = Math.exp(-safeAlpha * d);
    const cycles = (safeOmega * d - safeDelta * safePhase) / twoPi;
    const frac = cycles - Math.floor(cycles);
    const foldedTriangle = Math.abs(2 * frac - 1);
    const envelope = Math.max(0, Math.min(1, decay * foldedTriangle));
    envelopes[i] = envelope;
    lanes[i] = clampU8(Math.round(envelope * 255));
  }

  const packedWord = pack4xUProb8(lanes[0], lanes[1], lanes[2], lanes[3]);
  return { packedWord, lanes, envelopes };
}
    
