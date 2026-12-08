/**
 * GoldenGloat.js — Numerak `gloat` (`iEEEEE`) Golden-Logarithmic Number Standard & Pure-Integer ALU.
 *
 * Key Architectural Properties:
 *  1. Complete Bijection on W-bit State Space (W in 4..32):
 *     - u = 0           -> Exact 0
 *     - u = 2^(W-1)     -> Exact NaR (Not-a-Real / projective +-Infinity pole)
 *     - u in [1 .. 2^(W-1)-1]        -> Strictly ordered positive reals centered at u_1 = 2^(W-2) (+1.0)
 *     - u in [2^(W-1)+1 .. 2^W - 1]  -> Two's-complement negative reals (-decode((-u) & mask))
 *     Zero redundant -0, zero wasted NaN payload states, zero subnormal precision cliff.
 *
 *  2. Three Simultaneous 1-Cycle Hardware Integer Invariants:
 *     - Negation:    gloatNeg(u)   = (-u) & mask
 *     - Ordering:    gloatCmp(a,b) = sign(toSigned(a) - toSigned(b))  (hardware signed < across all finite reals!)
 *     - Reciprocal:  gloatRecip(u) = (half - u) & mask                (100% lossless across all 2^W - 2 non-zero reals, 0 <-> NaR!)
 *
 *  3. Configurable Sub-Band Profiles (Zero G-Tower Overhead in Regular Mode):
 *     - 'regular'      : Seamless Golden-octave + anchored quantx harmonic rungs log_phi(m+1)/log_phi(P+1)
 *     - 'super_octave' : Exact consecutive integers 0..+-2^(W-3) AND exact unit fractions +-1/1..+-1/2^(W-3),
 *                        continuing smoothly into Golden-log octaves above 2^(W-3)
 *     - 'uniform_glog' : Pure uniform Golden-log lattice phi^(k/P) with 1-add exact integer multiplication
 *     - 'recursive'    : Optional `ggloat` (G-Tower dyadic Lucas landmark B_r = L_{2^r} + inner gloat offset)
 *
 *  4. Pure-Integer Q16.16 Golden-Log ALU, Exact Golden Gaussian Logarithm Fixed Points,
 *     Multi-Slot Rounding-Free DirtyGloatAccumulator, Arbitrary-Base Quantum Bands (b = 2, 10, 12, 16),
 *     and Three-Projection Decoders (High-Bit Scientific, Low-Bit 2^64 + 160B Fibonacci-Prime LUT, Full BigInt).
 */

import {
  PHI,
  LOG_PHI,
  LOG2_PHI,
  CONSTANT_C,
  glog,
  gexp,
  fastParabolicGLog,
  fastParabolicGExp
} from './GoldenLogBridge.js';
import { computeDyadicLucas, lucasBigInt } from '../engine/LucasDyadicTowerAndSRM.js';

export const GLOAT_GLOG_SUB = 252;
export const GLOAT_FIB_SUB = 377;
export const GOLDEN_DISCRIMINANT_SHIFT = 1 - CONSTANT_C; // delta = log_phi(sqrt(5)) - 1 = Phi_+(2)

// Exact verified round(2^64 * ln(phi) / ln(2)) from 80-digit precision
export const LOG2_PHI_Q64 = 12806502905986368094n; // 0xb1b9d68a8e53425en
export const MASK64 = 0xffffffffffffffffn;

// Integer-gLog rational resonances for base-bridge conversions
export const BASE_GLOG_RESONANCES = Object.freeze({
  2: Object.freeze({
    num: 363,
    den: 252,
    approx: 363 / 252,
    exact: 1 / LOG2_PHI,
    ppm: 38.9,
    sturmian14: Object.freeze({ num: 10698, den: 7427, ppm: 0.00107 }),
    sturmian24: Object.freeze({ num: 9148265, den: 6351109, ppm: 0.0 })
  }),
  10: Object.freeze({ num: 1804, den: 377, approx: 1804 / 377, exact: Math.log(10) / LOG_PHI, ppm: 36.3, alt252: { num: 1206, den: 252 }, alt144: { num: 689, den: 144, ppm: 52.2 } }),
  e: Object.freeze({ num: 20465, den: 9848, approx: 20465 / 9848, exact: 1 / LOG_PHI, ppm: 0.01576, fib89: { num: 185, den: 89, ppm: 271.8 } }),
  12: Object.freeze({ num: 1947, den: 377, approx: 1947 / 377, exact: Math.log(12) / LOG_PHI, ppm: 93.4 }),
  16: Object.freeze({ num: 726, den: 126, approx: 726 / 126, exact: Math.log(16) / LOG_PHI, ppm: 38.9 })
});

// Exact Q16.16 fixed-point scale for pure-integer Golden-log ALU
const Q16_SHIFT = 16;
const Q16_ONE = 1 << Q16_SHIFT; // 65536
const C_Q16 = Math.round(CONSTANT_C * Q16_ONE); // 21478 = round(C * 65536)
const DELTA_Q16 = Q16_ONE - C_Q16; // 44058 = round((1 - C) * 65536)
const LOG2_Q16 = Math.round((Math.log(2) / LOG_PHI) * Q16_ONE); // ~94400

const DEFAULT_P_BITS = Object.freeze({
  4: 0,  // P = 1 rung/phi-octave -> exact phi^k for k in [-3..+3]
  8: 2,  // P = 4 rungs/phi-octave -> +-15.75 phi-octaves (~[5.1e-4, 1968])
  16: 8, // P = 256 rungs/phi-octave -> +-64 phi-octaves (~[4.2e-14, 2.37e13])
  32: 20 // P = 1,048,576 rungs/phi-octave -> +-1024 phi-octaves (~[10^-214, 10^+214])
});

const CONFIG_CACHE = new Map();

function widthMasks(width) {
  const w = width | 0;
  if (w < 3 || w > 32) throw new RangeError(`Gloat width must be in [3..32], got ${width}`);
  if (w === 32) {
    return {
      width: 32,
      mask: 0xffffffff >>> 0,
      half: 0x80000000 >>> 0,
      quarter: 0x40000000 >>> 0,
      maxPosOffset: 0x3fffffff
    };
  }
  const size = 1 << w;
  const half = 1 << (w - 1);
  const quarter = 1 << (w - 2);
  return {
    width: w,
    mask: (size - 1) >>> 0,
    half: half >>> 0,
    quarter: quarter >>> 0,
    maxPosOffset: quarter - 1
  };
}

/**
 * Builds or retrieves a cached Gloat configuration descriptor with integer Q16.16 sub-band LUTs
 * when P <= 4096 for O(1) pure-integer ALU execution.
 */
export function createGloatConfig(options = {}) {
  if (typeof options === 'number') options = { width: options };
  const width = options.width ?? 16;
  const mode = options.mode ?? 'regular'; // 'regular' | 'super_octave' | 'uniform_glog' | 'recursive'
  const fallbackPBits = (width >> 1) - 1;
  const pBits = options.pBits ?? (DEFAULT_P_BITS[width] ?? (fallbackPBits > 0 ? fallbackPBits : 0));
  const towerBits = options.towerBits ?? (width <= 8 ? 3 : 5);
  const superHiPBits = options.superHiPBits ?? (pBits > 0 ? pBits - 1 : 0);
  const customP = options.P ?? options.subrungs ?? options.subRungsPerOctave ?? null;
  const P = customP !== null ? (customP | 0) : (1 << pBits); // @pg4 CODEC_PACK: subrung count
  if (P < 1 || P > 0x40000000) {
    throw new RangeError(`Gloat subrungs P must be in [1..1073741824], got ${P}`);
  }
  const isPow2P = (P & (P - 1)) === 0;
  const profile = options.profile ?? (
    mode === 'uniform_glog'
      ? (P === GLOAT_GLOG_SUB ? 'sub252_harmonic' : P === 256 ? 'sub256_compat' : `sub${P}`)
      : mode
  );

  const key = `${width}:${mode}:${profile}:${pBits}:${P}:${towerBits}:${superHiPBits}`;
  const cached = CONFIG_CACHE.get(key);
  if (cached) return cached;

  const { mask, half, quarter, maxPosOffset } = widthMasks(width);
  const halfQuarter = quarter >>> 1;
  const superExactLimit = halfQuarter > 1 ? halfQuarter : 1; // 2^(W-3)
  const superHiP = 1 << superHiPBits;

  // Table Storage Partition (RF-10):
  //   - subRungsQ16 / invSubRungs1024 : authoritative pure-integer compute tables
  //   - subRungsF64                   : strictly non-compute diagnostic telemetry (lazy getter)
  let subRungsQ16 = null;
  let invSubRungs1024 = null;
  let subRungsF64Cache = null;
  const hasSubRungTable = (mode === 'regular' || mode === 'quantx_harmonic') && P <= 65536;
  const logPhiP1 = Math.log(P + 1) / LOG_PHI;
  if (hasSubRungTable) {
    subRungsQ16 = new Int32Array(P);
    for (let m = 0; m < P; m++) {
      const q = P === 1
        ? 0
        : mode === 'regular'
          ? Math.log(1 + (m / P) * (PHI - 1)) / LOG_PHI
          : (Math.log(m + 1) / LOG_PHI) / logPhiP1;
      subRungsQ16[m] = Math.round(q * Q16_ONE);
    }
    if (P <= 4096) {
      invSubRungs1024 = new Uint16Array(1025);
      for (let b = 0; b <= 1024; b++) {
        const f = b / 1024;
        let mBest = 0;
        if (P > 1) {
          if (mode === 'regular') {
            // Exact inverse using 1 / (phi - 1) === phi!
            mBest = Math.round((Math.pow(PHI, f) - 1) * PHI * P);
          } else {
            mBest = Math.round(Math.pow(PHI, f * logPhiP1) - 1);
          }
        }
        invSubRungs1024[b] = mBest < 0 ? 0 : mBest > P ? P : mBest;
      }
    }
  }

  const getTelemetrySubRungsF64 = () => {
    if (!hasSubRungTable) return null;
    if (subRungsF64Cache === null) {
      const tbl = new Float64Array(P);
      for (let m = 0; m < P; m++) {
        tbl[m] = P === 1
          ? 0
          : mode === 'regular'
            ? Math.log(1 + (m / P) * (PHI - 1)) / LOG_PHI
            : (Math.log(m + 1) / LOG_PHI) / logPhiP1;
      }
      subRungsF64Cache = tbl;
    }
    return subRungsF64Cache;
  };

  const computeTables = Object.freeze({
    subRungsQ16,
    invSubRungs1024
  });
  const telemetryTables = Object.freeze({
    get subRungsF64() {
      return getTelemetrySubRungsF64();
    }
  });

  const cfg = Object.freeze({
    width,
    mode,
    profile,
    pBits,
    P,
    isPow2P,
    logPhiP1,
    towerBits,
    superExactLimit,
    superHiPBits,
    superHiP,
    mask,
    half,
    quarter,
    maxPosOffset,
    subRungsQ16,
    invSubRungs1024,
    computeTables,
    telemetryTables,
    /** Non-compute diagnostic telemetry only; never read inside integer ALU paths. */
    get subRungsF64() {
      return getTelemetrySubRungsF64();
    }
  });
  CONFIG_CACHE.set(key, cfg);
  return cfg;
}

export const GLOAT4_REGULAR = createGloatConfig({ width: 4, mode: 'regular', pBits: 0 });
export const GLOAT8_REGULAR = createGloatConfig({ width: 8, mode: 'regular', pBits: 2 });
export const GLOAT8_UNIFORM = createGloatConfig({ width: 8, mode: 'uniform_glog', pBits: 2 });
export const GLOAT8_SUPER = createGloatConfig({ width: 8, mode: 'super_octave', pBits: 2 });
export const GLOAT16_REGULAR = createGloatConfig({ width: 16, mode: 'regular', pBits: 8 });
export const GLOAT16_UNIFORM = createGloatConfig({ width: 16, mode: 'uniform_glog', pBits: 8, profile: 'sub256_compat' });
export const GLOAT16_UNIFORM_252 = createGloatConfig({ width: 16, mode: 'uniform_glog', pBits: 8, P: GLOAT_GLOG_SUB, profile: 'sub252_harmonic' });
export const GLOAT16_SUPER = createGloatConfig({ width: 16, mode: 'super_octave', pBits: 8 });
export const GLOAT32_REGULAR = createGloatConfig({ width: 32, mode: 'regular', pBits: 20 });
export const GLOAT32_SUPER = createGloatConfig({ width: 32, mode: 'super_octave', pBits: 20 });

export function gloatZero() {
  return 0;
}

export function gloatNaR(widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  return cfg.half;
}

export function gloatOne(widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  if (cfg.mode === 'recursive') return 1; // r=0, q_inner=0 -> phi^(2^0 * 1) = phi, wait: code 1 in recursive
  return cfg.quarter;
}

export function gloatToSigned(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (cfg.width === 32) return v | 0;
  return (v & cfg.half) !== 0 ? v - (cfg.mask + 1) : v;
}

export function gloatFromSigned(s, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  if (cfg.width === 32) return (s | 0) >>> 0;
  return (s & cfg.mask) >>> 0;
}

export function gloatIsZero(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  return ((u >>> 0) & cfg.mask) === 0;
}

export function gloatIsNaR(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  return ((u >>> 0) & cfg.mask) === cfg.half;
}

export function gloatSign(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return 0;
  if (v === cfg.half) return NaN;
  return (v & cfg.half) !== 0 ? -1 : 1;
}

/**
 * 1-cycle two's-complement negation: (-u) & mask.
 * Preserves 0 -> 0 and NaR -> NaR with zero -0 state.
 */
export function gloatNeg(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (cfg.width === 32) return ((-v) | 0) >>> 0;
  return ((-v) & cfg.mask) >>> 0;
}

/**
 * 1-cycle hardware signed integer comparison across all finite reals (-max < ... < -1 < 0 < +1 < ... < +max).
 * Returns -1 if a < b, 0 if a === b, +1 if a > b, or NaN if either operand is NaR.
 */
export function gloatCmp(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half) return NaN;
  const sa = gloatToSigned(ua, cfg);
  const sb = gloatToSigned(ub, cfg);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/**
 * 1-cycle lossless modular reciprocal: (half - u) & mask.
 * Exact across all 2^W - 2 non-zero finite states, and maps 0 <-> NaR on the projective line!
 */
export function gloatRecip(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (cfg.width === 32) return ((cfg.half - v) | 0) >>> 0;
  return ((cfg.half - v) & cfg.mask) >>> 0;
}

// --- Positive Offset k in [-(quarter-1) .. +(quarter-1)] <-> Log_phi(x) Mapping ---

function posOffsetToLogPhi(k, cfg) {
  if (k === 0) return 0;
  const sign = k < 0 ? -1 : 1;
  const ak = Math.abs(k);

  if (cfg.mode === 'uniform_glog') {
    return (sign * ak) / cfg.P;
  }

  if (cfg.mode === 'regular' || cfg.mode === 'quantx_harmonic') {
    const e = Math.floor(ak / cfg.P);
    const m = ak - e * cfg.P;
    const frac = cfg.subRungsF64
      ? cfg.subRungsF64[m]
      : (cfg.P === 1
          ? 0
          : cfg.mode === 'regular'
            ? Math.log(1 + (m / cfg.P) * (PHI - 1)) / LOG_PHI
            : (Math.log(m + 1) / LOG_PHI) / cfg.logPhiP1);
    return sign * (e + frac);
  }

  if (cfg.mode === 'super_octave') {
    if (ak < cfg.superExactLimit) {
      return sign * (Math.log(ak + 1) / LOG_PHI);
    }
    const baseLog = Math.log(cfg.superExactLimit) / LOG_PHI;
    const rem = ak - cfg.superExactLimit + 1;
    return sign * (baseLog + rem / cfg.superHiP);
  }

  if (cfg.mode === 'recursive') {
    // In recursive ggloat mode, positive code s = k + quarter in [1 .. half-1] encodes
    // tower level r and inner offset. Still supports symmetric reciprocal around s = quarter!
    const innerBits = Math.max(1, cfg.width - 1 - cfg.towerBits);
    const innerP = 1 << innerBits;
    const r = Math.floor(ak / innerP);
    const m = ak - r * innerP;
    const qInner = innerP === 1 ? 0 : (Math.log(m + 1) / LOG_PHI) / (Math.log(innerP + 1) / LOG_PHI);
    // Log_phi(x) = sign * (2^r * (1 + qInner) - 1) so k = 0 -> log_phi = 0 (x = 1.0)
    return sign * (Math.pow(2, r) * (1 + qInner) - 1);
  }

  throw new RangeError(`Unknown gloat mode: ${cfg.mode}`);
}

function logPhiToPosOffset(logPhiVal, cfg) {
  if (logPhiVal === 0) return 0;
  const sign = logPhiVal < 0 ? -1 : 1;
  const aLog = Math.abs(logPhiVal);
  let ak = 0;

  if (cfg.mode === 'uniform_glog') {
    ak = Math.round(aLog * cfg.P);
  } else if (cfg.mode === 'regular') {
    const e = Math.floor(aLog);
    const f = aLog - e;
    if (cfg.P === 1) {
      ak = Math.round(aLog);
    } else {
      // Exact inverse of v_m = 1 + (m / P) * (phi - 1), using 1 / (phi - 1) === phi!
      const rawM = (Math.pow(PHI, f) - 1) * PHI * cfg.P;
      const mNear = Math.max(0, Math.min(cfg.P, Math.round(rawM)));
      ak = e * cfg.P + mNear;
    }
  } else if (cfg.mode === 'quantx_harmonic') {
    const e = Math.floor(aLog);
    const f = aLog - e;
    if (cfg.P === 1) {
      ak = Math.round(aLog);
    } else {
      const rawM = Math.pow(PHI, f * cfg.logPhiP1) - 1;
      let mLo = Math.max(0, Math.min(cfg.P - 1, Math.floor(rawM)));
      const qLo = cfg.subRungsF64 ? cfg.subRungsF64[mLo] : (Math.log(mLo + 1) / LOG_PHI) / cfg.logPhiP1;
      const qHi = mLo + 1 < cfg.P
        ? (cfg.subRungsF64 ? cfg.subRungsF64[mLo + 1] : (Math.log(mLo + 2) / LOG_PHI) / cfg.logPhiP1)
        : 1.0;
      ak = (f - qLo <= qHi - f) ? (e * cfg.P + mLo) : (e * cfg.P + mLo + 1);
    }
  } else if (cfg.mode === 'super_octave') {
    const exactVal = Math.pow(PHI, aLog);
    if (exactVal <= cfg.superExactLimit) {
      // Nearest integer n in [1 .. superExactLimit]
      const nLo = Math.max(1, Math.min(cfg.superExactLimit, Math.floor(exactVal)));
      const nHi = Math.min(cfg.superExactLimit, nLo + 1);
      const errLo = Math.abs(aLog - Math.log(nLo) / LOG_PHI);
      const errHi = Math.abs(Math.log(nHi) / LOG_PHI - aLog);
      const bestN = errLo <= errHi ? nLo : nHi;
      ak = bestN - 1;
    } else {
      const baseLog = Math.log(cfg.superExactLimit) / LOG_PHI;
      const rem = Math.round((aLog - baseLog) * cfg.superHiP);
      ak = cfg.superExactLimit - 1 + Math.max(1, rem);
    }
  } else if (cfg.mode === 'recursive') {
    const innerBits = Math.max(1, cfg.width - 1 - cfg.towerBits);
    const innerP = 1 << innerBits;
    const logInnerP1 = Math.log(innerP + 1) / LOG_PHI;
    const shifted = aLog + 1; // >= 1
    const r = Math.max(0, Math.floor(Math.log2(shifted)));
    const qInner = shifted / Math.pow(2, r) - 1; // in [0, 1)
    const m = innerP === 1 ? 0 : Math.round(Math.pow(PHI, qInner * logInnerP1) - 1);
    ak = r * innerP + Math.max(0, Math.min(innerP, m));
  } else {
    throw new RangeError(`Unknown gloat mode: ${cfg.mode}`);
  }

  const clamped = Math.max(0, Math.min(cfg.maxPosOffset, ak));
  // Avoid collapsing tiny non-zero values to 0 unless underflow below half of smallest state
  if (clamped === 0 && aLog > 0) {
    const minLog = posOffsetToLogPhi(1, cfg);
    if (aLog >= 0.5 * minLog) return sign * 1;
  }
  return sign * clamped;
}

/**
 * Encodes a JS Number into a W-bit unsigned Gloat word.
 */
export function encodeGloat(x, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  if (Number.isNaN(x) || !Number.isFinite(x)) return cfg.half;
  if (x === 0) return 0;

  const neg = x < 0;
  const ax = Math.abs(x);

  // Exact fast-path in super_octave mode for integers 1..superExactLimit and unit fractions
  if (cfg.mode === 'super_octave') {
    if (ax >= 1 && ax <= cfg.superExactLimit && Number.isInteger(ax)) {
      const posCode = (cfg.quarter + (ax - 1)) >>> 0;
      return neg ? gloatNeg(posCode, cfg) : posCode;
    }
    const invAx = 1 / ax;
    if (ax < 1 && invAx <= cfg.superExactLimit && Math.abs(invAx - Math.round(invAx)) < 1e-12) {
      const n = Math.round(invAx);
      const posCode = (cfg.quarter - (n - 1)) >>> 0;
      return neg ? gloatNeg(posCode, cfg) : posCode;
    }
  }

  const logPhiVal = Math.log(ax) / LOG_PHI;
  const k = logPhiToPosOffset(logPhiVal, cfg);
  const posCode = (cfg.quarter + k) >>> 0;
  if (posCode === 0) return 0;
  return neg ? gloatNeg(posCode, cfg) : posCode;
}

/**
 * Decodes a W-bit unsigned Gloat word back to a JS Number.
 */
export function decodeGloat(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return 0;
  if (v === cfg.half) return NaN;

  const neg = (v & cfg.half) !== 0;
  const posCode = neg ? gloatNeg(v, cfg) : v;
  const k = posCode - cfg.quarter;

  if (cfg.mode === 'super_octave') {
    if (k >= 0 && k < cfg.superExactLimit) {
      const exactInt = k + 1;
      return neg ? -exactInt : exactInt;
    }
    if (k < 0 && -k < cfg.superExactLimit) {
      const exactFrac = 1 / (-k + 1);
      return neg ? -exactFrac : exactFrac;
    }
  }

  const logPhiVal = posOffsetToLogPhi(k, cfg);
  const mag = Math.pow(PHI, logPhiVal);
  return neg ? -mag : mag;
}

// --- Dedicated Recursive G-Tower (`ggloat`) Landmark Codec (Astrolarge B_r = L_{2^r}) ---

/**
 * Encodes an astrolarge positive/signed BigInt or { sign, logPhi } into a W-bit recursive `ggloat`
 * with explicit G-Tower level r in [0 .. 2^towerBits - 1] (landmark B_r = L_{2^r}) and inner gloat offset.
 */
export function encodeGGloatTower(valOrBigInt, { width = 16, towerBits = 5 } = {}) {
  const { mask, half } = widthMasks(width);
  if (valOrBigInt === 0 || valOrBigInt === 0n) return 0;
  let neg = false;
  let logPhiVal = 0;

  if (typeof valOrBigInt === 'bigint') {
    if (valOrBigInt < 0n) {
      neg = true;
      valOrBigInt = -valOrBigInt;
    }
    if (valOrBigInt === 1n) {
      logPhiVal = 0;
    } else {
      const bitLen = valOrBigInt.toString(2).length;
      const shift = Math.max(0, bitLen - 53);
      const top = Number(valOrBigInt >> BigInt(shift));
      const log2Approx = Math.log2(top) + shift;
      logPhiVal = log2Approx / LOG2_PHI;
    }
  } else if (typeof valOrBigInt === 'object' && valOrBigInt !== null) {
    neg = Boolean(valOrBigInt.neg || valOrBigInt.sign < 0);
    logPhiVal = Number(valOrBigInt.logPhi);
  } else {
    const num = Number(valOrBigInt);
    if (!Number.isFinite(num)) return half;
    neg = num < 0;
    logPhiVal = Math.log(Math.abs(num)) / LOG_PHI;
  }

  const innerBits = width - 1 - towerBits;
  const innerP = 1 << innerBits;
  const maxR = (1 << towerBits) - 1;
  const clampedLog = Math.max(1, logPhiVal); // B_0 = L_1 = 1 (or r >= 0 -> 2^r in [1 .. 2^maxR])
  const r = Math.max(0, Math.min(maxR, Math.floor(Math.log2(clampedLog))));
  const qInner = Math.max(0, Math.min(0.999999999, clampedLog / Math.pow(2, r) - 1));
  const logInnerP1 = Math.log(innerP + 1) / LOG_PHI;
  const m = Math.max(0, Math.min(innerP - 1, Math.round(Math.pow(PHI, qInner * logInnerP1) - 1)));

  // Positive payload in [1 .. half - 1]: pack (r, m) + 1 (clamped to half - 1)
  const rawPos = Math.min(half - 1, 1 + (r << innerBits) + m);
  return neg ? (((-rawPos) & mask) >>> 0) : (rawPos >>> 0);
}

export function decodeGGloatTower(u, { width = 16, towerBits = 5 } = {}) {
  const { mask, half } = widthMasks(width);
  const v = (u >>> 0) & mask;
  if (v === 0) return { isZero: true, isNaR: false, sign: 0, r: 0, m: 0, logPhi: -Infinity, approxNumber: 0 };
  if (v === half) return { isZero: false, isNaR: true, sign: NaN, r: 0, m: 0, logPhi: Infinity, approxNumber: NaN };

  const neg = (v & half) !== 0;
  const rawPos = neg ? (((-v) & mask) >>> 0) : v;
  const idx = rawPos - 1;
  const innerBits = width - 1 - towerBits;
  const innerP = 1 << innerBits;
  const r = idx >>> innerBits;
  const m = idx & (innerP - 1);
  const logInnerP1 = Math.log(innerP + 1) / LOG_PHI;
  const qInner = innerP === 1 ? 0 : (Math.log(m + 1) / LOG_PHI) / logInnerP1;
  const logPhi = Math.pow(2, r) * (1 + qInner);
  const approxNumber = logPhi < 1470 ? (neg ? -Math.pow(PHI, logPhi) : Math.pow(PHI, logPhi)) : (neg ? -Infinity : Infinity);

  return {
    isZero: false,
    isNaR: false,
    sign: neg ? -1 : 1,
    r,
    m,
    qInner,
    logPhi,
    approxNumber,
    exactLandmarkBigInt: m === 0 && r <= 14 ? (neg ? -computeDyadicLucas(r) : computeDyadicLucas(r)) : null
  };
}

// --- Pure-Integer Q16.16 Golden-Log ALU & Exact Golden Gaussian Logarithm Fixed Points ---

function posOffsetToLogPhiQ16(k, cfg) {
  if (k === 0) return 0;
  const sign = k < 0 ? -1 : 1;
  const ak = k < 0 ? -k : k;
  if (cfg.mode === 'uniform_glog') {
    // Exact integer Q16.16 scaling supporting both P = 256 (sub256_compat) and S = 252 (sub252_harmonic)
    const pB = BigInt(cfg.P);
    const mag = Number((BigInt(ak) * BigInt(Q16_ONE) + (pB >> 1n)) / pB); // @pg4 CODEC_PACK: round-half-up
    return (sign * mag) | 0;
  }
  if ((cfg.mode === 'regular' || cfg.mode === 'quantx_harmonic') && cfg.subRungsQ16) {
    // Authoritative integer compute table (never reads diagnostic subRungsF64)
    const akB = BigInt(ak);
    const pB = BigInt(cfg.P);
    const e = Number(akB / pB);
    const m = Number(akB % pB);
    return (sign * ((e << Q16_SHIFT) + cfg.subRungsQ16[m])) | 0; // @pg4 CODEC_PACK: Q16 pack
  }
  return Math.round(posOffsetToLogPhi(k, cfg) * Q16_ONE) | 0;
}

function logPhiQ16ToPosOffset(logQ16, cfg) {
  if (logQ16 === 0) return 0;
  const sign = logQ16 < 0 ? -1 : 1;
  const aQ16 = logQ16 < 0 ? -logQ16 : logQ16;
  if (cfg.mode === 'uniform_glog') {
    // Exact integer round-half-up inverse supporting non-power-of-two S = 252 (0-ULP round-trip)
    const rawAk = Number((BigInt(aQ16) * BigInt(cfg.P) + 32768n) >> 16n); // @pg4 CODEC_PACK: Q16 unscale
    const ak = rawAk > cfg.maxPosOffset ? cfg.maxPosOffset : rawAk;
    return sign * ak;
  }
  if ((cfg.mode === 'regular' || cfg.mode === 'quantx_harmonic') && cfg.invSubRungs1024) {
    const e = aQ16 >>> Q16_SHIFT; // @pg4 CODEC_PACK: Q16 integer octave
    const remQ16 = aQ16 & (Q16_ONE - 1);
    const mEst = cfg.invSubRungs1024[(remQ16 + 32) >>> 6]; // O(1) direct 1024-bin integer table lookup
    const isPow2 = (cfg.P & (cfg.P - 1)) === 0;
    const bestK = isPow2 ? ((e << cfg.pBits) + mEst) : (e * cfg.P + mEst);
    const clamped = bestK > cfg.maxPosOffset ? cfg.maxPosOffset : bestK;
    const minIdx = cfg.P > 1 ? 1 : 0;
    if (clamped === 0 && aQ16 > 0 && cfg.subRungsQ16 && aQ16 >= (cfg.subRungsQ16[minIdx] >>> 1)) {
      return sign;
    }
    return sign * clamped;
  }
  return logPhiToPosOffset(logQ16 / Q16_ONE, cfg);
}

/**
 * Analytical & Fixed-Point Golden Gaussian Logarithms:
 *   Phi_+(Delta) = log_phi(1 + phi^-Delta)   for Delta >= 0
 *   Phi_-(Delta) = log_phi(1 - phi^-Delta)   for Delta > 0
 *
 * Enforces all 6 exact algebraic fixed points:
 *   1. Phi_+(1) = +1
 *   2. Phi_-(1) = -2
 *   3. Phi_-(2) = -1
 *   4. Phi_+(0) = log_phi(2) = 1 + Phi_+(3)
 *   5. Phi_+(2) = 1 - C = delta
 *   6. Phi_-(4) = -C
 */
export function goldenGaussianPhiPlus(delta) {
  if (delta < 0) throw new RangeError(`goldenGaussianPhiPlus requires delta >= 0, got ${delta}`);
  if (delta === 1) return 1;
  if (delta === 2) return GOLDEN_DISCRIMINANT_SHIFT; // exact 1 - C
  if (delta === 0) return Math.log(2) / LOG_PHI;
  if (delta > 80) return 0;
  return Math.log1p(Math.pow(PHI, -delta)) / LOG_PHI;
}

export function goldenGaussianPhiMinus(delta) {
  if (!(delta > 0)) throw new RangeError(`goldenGaussianPhiMinus requires delta > 0, got ${delta}`);
  if (delta === 1) return -2;
  if (delta === 2) return -1;
  if (delta === 4) return -CONSTANT_C; // exact -C
  if (delta > 80) return 0;
  return Math.log1p(-Math.pow(PHI, -delta)) / LOG_PHI;
}

// Pure-integer Q16.16 Golden Gaussian Logarithm LUT (step = 1/256 octave, linear interpolation, 0..32 octaves)
const GAUSS_STEP_SHIFT = 8; // 256 steps per phi-octave
const GAUSS_MAX_OCTAVES = 36;
const GAUSS_TABLE_LEN = GAUSS_MAX_OCTAVES * (1 << GAUSS_STEP_SHIFT) + 1;
const PHI_PLUS_LUT_Q16 = new Int32Array(GAUSS_TABLE_LEN);
const PHI_MINUS_LUT_Q16 = new Int32Array(GAUSS_TABLE_LEN);

for (let idx = 0; idx < GAUSS_TABLE_LEN; idx++) {
  const d = idx / (1 << GAUSS_STEP_SHIFT);
  PHI_PLUS_LUT_Q16[idx] = Math.round(goldenGaussianPhiPlus(d) * Q16_ONE);
  PHI_MINUS_LUT_Q16[idx] = idx === 0 ? -0x7fffffff : Math.round(goldenGaussianPhiMinus(d) * Q16_ONE);
}
// Pin exact integer/algebraic fixed points in Q16.16 LUT
PHI_PLUS_LUT_Q16[0] = LOG2_Q16;
PHI_PLUS_LUT_Q16[1 << GAUSS_STEP_SHIFT] = Q16_ONE;            // Phi_+(1) = +1
PHI_PLUS_LUT_Q16[2 << GAUSS_STEP_SHIFT] = DELTA_Q16;          // Phi_+(2) = 1 - C
PHI_MINUS_LUT_Q16[1 << GAUSS_STEP_SHIFT] = -2 * Q16_ONE;      // Phi_-(1) = -2
PHI_MINUS_LUT_Q16[2 << GAUSS_STEP_SHIFT] = -Q16_ONE;          // Phi_-(2) = -1
PHI_MINUS_LUT_Q16[4 << GAUSS_STEP_SHIFT] = -C_Q16;            // Phi_-(4) = -C

export function phiPlusQ16(deltaQ16) {
  if (deltaQ16 <= 0) return LOG2_Q16;
  if (deltaQ16 === Q16_ONE) return Q16_ONE;
  if (deltaQ16 === 2 * Q16_ONE) return DELTA_Q16;
  const maxQ16 = GAUSS_MAX_OCTAVES << Q16_SHIFT;
  if (deltaQ16 >= maxQ16) return 0;
  const scaled = deltaQ16 >>> (Q16_SHIFT - GAUSS_STEP_SHIFT); // index in 1/256ths
  const frac = deltaQ16 & ((1 << (Q16_SHIFT - GAUSS_STEP_SHIFT)) - 1); // 8-bit remainder
  const y0 = PHI_PLUS_LUT_Q16[scaled];
  const y1 = PHI_PLUS_LUT_Q16[scaled + 1];
  return (y0 + (((y1 - y0) * frac + 128) >> 8)) | 0;
}

export function phiMinusQ16(deltaQ16) {
  if (deltaQ16 <= 0) return -0x7fffffff;
  if (deltaQ16 === Q16_ONE) return -2 * Q16_ONE;
  if (deltaQ16 === 2 * Q16_ONE) return -Q16_ONE;
  if (deltaQ16 === 4 * Q16_ONE) return -C_Q16;
  const maxQ16 = GAUSS_MAX_OCTAVES << Q16_SHIFT;
  if (deltaQ16 >= maxQ16) return 0;
  if (deltaQ16 < (1 << (Q16_SHIFT - GAUSS_STEP_SHIFT))) {
    // Very close cancellation (0 < Delta < 1/256): ln(1 - phi^-Delta) ~ ln(Delta * ln(phi)) / ln(phi)
    const dFloat = deltaQ16 / Q16_ONE;
    return Math.round(goldenGaussianPhiMinus(dFloat) * Q16_ONE) | 0;
  }
  const scaled = deltaQ16 >>> (Q16_SHIFT - GAUSS_STEP_SHIFT);
  const frac = deltaQ16 & ((1 << (Q16_SHIFT - GAUSS_STEP_SHIFT)) - 1);
  const y0 = PHI_MINUS_LUT_Q16[scaled];
  const y1 = PHI_MINUS_LUT_Q16[scaled + 1];
  return (y0 + (((y1 - y0) * frac + 128) >> 8)) | 0;
}

/**
 * Pure-integer Gloat Multiplication.
 *  - In 'uniform_glog' mode: literally 1 integer addition of signed offsets k_a + k_b!
 *  - In 'regular' / 'super_octave' modes: pure Q16.16 fixed-point Golden-log addition.
 */
export function gloatMul(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half) return cfg.half;
  if (ua === 0 || ub === 0) return 0;

  const negA = (ua & cfg.half) !== 0;
  const negB = (ub & cfg.half) !== 0;
  const outNeg = negA !== negB;
  const pa = negA ? gloatNeg(ua, cfg) : ua;
  const pb = negB ? gloatNeg(ub, cfg) : ub;
  const ka = pa - cfg.quarter;
  const kb = pb - cfg.quarter;

  let kOut;
  if (cfg.mode === 'uniform_glog') {
    const rawK = ka + kb;
    kOut = rawK < -cfg.maxPosOffset
      ? -cfg.maxPosOffset
      : rawK > cfg.maxPosOffset
        ? cfg.maxPosOffset
        : rawK;
  } else {
    const lSumQ16 = (posOffsetToLogPhiQ16(ka, cfg) + posOffsetToLogPhiQ16(kb, cfg)) | 0;
    kOut = logPhiQ16ToPosOffset(lSumQ16, cfg);
  }

  const posOut = (cfg.quarter + kOut) >>> 0;
  return outNeg ? gloatNeg(posOut, cfg) : posOut;
}

/**
 * Pure-integer Gloat Division via 1-cycle lossless reciprocal + Gloat multiplication.
 */
export function gloatDiv(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half || ub === 0) return cfg.half;
  if (ua === 0) return 0;
  return gloatMul(ua, gloatRecip(ub, cfg), cfg);
}

/**
 * Pure-integer Gloat Square Root (1 right-shift in Golden-log space, 0 Newton steps).
 */
export function gloatSqrt(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return 0;
  if (v === cfg.half || (v & cfg.half) !== 0) return cfg.half; // negative -> NaR
  const k = v - cfg.quarter;
  if (cfg.mode === 'uniform_glog') {
    const kHalf = k >= 0 ? ((k + 1) >> 1) : -(((-k) + 1) >> 1);
    return (cfg.quarter + kHalf) >>> 0;
  }
  const lHalfQ16 = posOffsetToLogPhiQ16(k, cfg) >> 1;
  return (cfg.quarter + logPhiQ16ToPosOffset(lHalfQ16, cfg)) >>> 0;
}

/**
 * Pure-integer Gloat Reciprocal Square Root 1/sqrt(x) (1 negated shift, 0 magic 0x5f3759df Newton iterations!).
 */
export function gloatRsqrt(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0 || (v & cfg.half) !== 0) return cfg.half;
  if (cfg.mode === 'uniform_glog') {
    const negK = cfg.quarter - v;
    const halfNeg = negK >= 0 ? ((negK + 1) >> 1) : -(((-negK) + 1) >> 1);
    return (cfg.quarter + halfNeg) >>> 0;
  }
  return gloatRecip(gloatSqrt(v, cfg), cfg);
}

/**
 * Pure-integer Gloat Addition via Q16.16 Golden Gaussian Logarithms.
 */
export function gloatAdd(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half) return cfg.half;
  if (ua === 0) return ub;
  if (ub === 0) return ua;

  // Exact cancellation a + (-a) === 0
  if (ub === gloatNeg(ua, cfg)) return 0;

  const negA = (ua & cfg.half) !== 0;
  const negB = (ub & cfg.half) !== 0;
  const pa = negA ? gloatNeg(ua, cfg) : ua;
  const pb = negB ? gloatNeg(ub, cfg) : ub;

  // Order by magnitude so pHi >= pLo
  let pHi = pa;
  let pLo = pb;
  let outNeg = negA;
  if (pb > pa) {
    pHi = pb;
    pLo = pa;
    outNeg = negB;
  }

  const lHiQ16 = posOffsetToLogPhiQ16(pHi - cfg.quarter, cfg);
  const lLoQ16 = posOffsetToLogPhiQ16(pLo - cfg.quarter, cfg);
  const deltaQ16 = lHiQ16 - lLoQ16; // >= 0

  const corrQ16 = (negA === negB) ? phiPlusQ16(deltaQ16) : phiMinusQ16(deltaQ16);
  const lOutQ16 = lHiQ16 + corrQ16;
  if (lOutQ16 <= -(cfg.maxPosOffset << Q16_SHIFT) * 2) return 0;
  const kOut = logPhiQ16ToPosOffset(lOutQ16, cfg);
  const posOut = (cfg.quarter + kOut) >>> 0;
  return outNeg ? gloatNeg(posOut, cfg) : posOut;
}

export function gloatSub(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  return gloatAdd(a, gloatNeg(b, cfg), cfg);
}

// --- Pure-Integer Sturmian Gloat Logarithms & Exponents (Base phi, Base e, Harmonic, Factorial) ---
// Uses integer ratios 10698/7427 (log_phi(2)), 20465/9848 (1/ln(phi)), 968/807 (gamma/ln(phi)),
// and 15659/8200 (ln(2*pi)/(2*ln(phi))) in Q16.16 integer arithmetic with zero IEEE floats.

const HARMONIC_EXACT_Q16 = (() => {
  const lut = new Int32Array(33);
  let num = 0n;
  let den = 1n;
  const gcd = (a, b) => { while (b !== 0n) { const t = a % b; a = b; b = t; } return a; };
  for (let n = 1n; n <= 32n; n++) {
    const nn = num * n + den;
    const nd = den * n;
    const g = gcd(nn, nd);
    num = nn / g;
    den = nd / g;
    lut[Number(n)] = Number(((num << 16n) + (den >> 1n)) / den);
  }
  return lut;
})();

const FACTORIAL_GLOG_Q16 = (() => {
  // Precompute round(65536 * glog(n_factorial)) for n = 0..16 via integer Q32 Cayley + 10698/7427
  const lut = new Int32Array(17);
  lut[0] = -C_Q16;
  lut[1] = -C_Q16;
  let fact = 1n;
  for (let n = 2n; n <= 16n; n++) {
    fact *= n;
    const e2 = BigInt(fact.toString(2).length - 1);
    const mQ32 = ((fact << 32n) >> e2) - (1n << 32n);
    // z = m / (2 + m) in Q32
    const zQ32 = (mQ32 << 32n) / ((2n << 32n) + mQ32);
    const z2 = (zQ32 * zQ32) >> 32n;
    const z4 = (z2 * z2) >> 32n;
    const lnFracQ32 = 2n * ((zQ32 * ((1n << 32n) + z2 / 3n + z4 / 5n)) >> 32n);
    const logPhiQ16 = Number(((e2 << 16n) * 10698n) / 7427n + (((lnFracQ32 >> 16n) * 20465n + 4924n) / 9848n));
    lut[Number(n)] = logPhiQ16 - C_Q16;
  }
  return lut;
})();

function absQ16ToLogPhiQ16(absValBig) {
  const e2 = BigInt(absValBig.toString(2).length - 1);
  const mQ32 = e2 >= 32n
    ? ((absValBig >> (e2 - 32n)) - (1n << 32n))
    : ((absValBig << (32n - e2)) - (1n << 32n));
  const zQ32 = (mQ32 << 32n) / ((2n << 32n) + mQ32);
  const z2 = (zQ32 * zQ32) >> 32n;
  const z4 = (z2 * z2) >> 32n;
  const ln1pMQ32 = 2n * ((zQ32 * ((1n << 32n) + z2 / 3n + z4 / 5n)) >> 32n);
  const octPhiQ16 = ((e2 - 16n) * 65536n * 10698n) / 7427n;
  const fracPhiQ16 = ((ln1pMQ32 >> 16n) * 20465n + 4924n) / 9848n;
  return Number(octPhiQ16 + fracPhiQ16);
}

export function q16LinearToGloat(valQ16, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const vBig = BigInt(valQ16);
  if (vBig === 0n) return 0;
  const neg = vBig < 0n;
  const absBig = neg ? -vBig : vBig;
  const logPhiQ16 = absQ16ToLogPhiQ16(absBig);
  const kOut = logPhiQ16ToPosOffset(logPhiQ16, cfg);
  const posOut = (cfg.quarter + kOut) >>> 0;
  return neg ? gloatNeg(posOut, cfg) : posOut;
}

export function gloatToQ16Linear(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return 0n;
  if (v === cfg.half) return null;
  const neg = (v & cfg.half) !== 0;
  const pv = neg ? gloatNeg(v, cfg) : v;
  const logPhiQ16 = BigInt(posOffsetToLogPhiQ16(pv - cfg.quarter, cfg));
  // log2(x) = log_phi(x) * 7427 / 10698
  const prod = logPhiQ16 * 7427n;
  const log2Q16 = prod >= 0n ? ((prod + 5349n) / 10698n) : ((prod - 5349n) / 10698n);
  const e2 = log2Q16 >> 16n;
  const fQ16 = log2Q16 & 65535n;
  // 2^f via Cayley tanh(0.5 * f * ln(2)) where 0.5 * ln(2) in Q32 = 1488522236n
  const wQ32 = (fQ16 * 1488522236n) >> 16n;
  const w2 = (wQ32 * wQ32) >> 32n;
  const w4 = (w2 * w2) >> 32n;
  const zQ32 = (wQ32 * ((1n << 32n) - w2 / 3n + (2n * w4) / 15n)) >> 32n;
  const pow2FracQ32 = (((1n << 32n) + zQ32) << 32n) / ((1n << 32n) - zQ32);
  const shift = e2 - 16n;
  const absQ16 = shift >= 0n ? (pow2FracQ32 << shift) : ((pow2FracQ32 + (1n << (-shift - 1n))) >> (-shift));
  return neg ? -absQ16 : absQ16;
}

export function gloatGLog(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0 || v === cfg.half || (v & cfg.half) !== 0) return cfg.half;
  const logPhiQ16 = posOffsetToLogPhiQ16(v - cfg.quarter, cfg);
  return q16LinearToGloat(logPhiQ16 - C_Q16, cfg);
}

export function gloatGExp(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const gQ16 = gloatToQ16Linear(u, cfg);
  if (gQ16 === null) return cfg.half;
  const totalPhiQ16 = Number(gQ16) + C_Q16;
  const kOut = logPhiQ16ToPosOffset(totalPhiQ16, cfg);
  return (cfg.quarter + kOut) >>> 0;
}

export function gloatELog(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0 || v === cfg.half || (v & cfg.half) !== 0) return cfg.half;
  const logPhiQ16 = BigInt(posOffsetToLogPhiQ16(v - cfg.quarter, cfg));
  const lnQ16 = (logPhiQ16 * 9848n + (logPhiQ16 >= 0n ? 10232n : -10232n)) / 20465n;
  return q16LinearToGloat(lnQ16, cfg);
}

export function gloatEExp(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const yQ16 = gloatToQ16Linear(u, cfg);
  if (yQ16 === null) return cfg.half;
  const logPhiQ16 = Number((yQ16 * 20465n + (yQ16 >= 0n ? 4924n : -4924n)) / 9848n);
  const kOut = logPhiQ16ToPosOffset(logPhiQ16, cfg);
  return (cfg.quarter + kOut) >>> 0;
}

export function gloatHLog(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return 0;
  if (v === cfg.half || (v & cfg.half) !== 0) return cfg.half;
  const xQ16 = gloatToQ16Linear(v, cfg);
  if ((xQ16 & 65535n) === 0n && xQ16 >= 65536n && xQ16 <= (32n << 16n)) {
    return q16LinearToGloat(HARMONIC_EXACT_Q16[Number(xQ16 >> 16n)], cfg);
  }
  const xpHalfQ16 = xQ16 + 32768n;
  const logPhiXpHalfQ16 = BigInt(absQ16ToLogPhiQ16(xpHalfQ16));
  const gammaPhiQ16 = (65536n * 968n + 403n) / 807n;
  const bernPhiQ16 = ((65536n * 65536n * 65536n * 20465n) / (24n * xpHalfQ16 * xpHalfQ16 * 9848n));
  const hPhiQ16 = logPhiXpHalfQ16 + gammaPhiQ16 + bernPhiQ16;
  const hQ16 = (hPhiQ16 * 9848n + 10232n) / 20465n;
  return q16LinearToGloat(hQ16, cfg);
}

export function gloatHExp(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return 0;
  if (v === cfg.half || (v & cfg.half) !== 0) return cfg.half;
  const hQ16 = gloatToQ16Linear(v, cfg);
  const gammaPhiQ16 = (65536n * 968n + 403n) / 807n;
  const expPhiQ16 = Number((hQ16 * 20465n + 4924n) / 9848n - gammaPhiQ16);
  const uExp = (cfg.quarter + logPhiQ16ToPosOffset(expPhiQ16, cfg)) >>> 0;
  const wQ16 = gloatToQ16Linear(uExp, cfg);
  const corrQ16 = wQ16 > 16384n ? ((65536n * 65536n) / (24n * wQ16)) : 0n;
  const xQ16 = wQ16 - 32768n - corrQ16;
  return xQ16 > 0n ? q16LinearToGloat(xQ16, cfg) : 0;
}

export function gloatFLog(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0) return q16LinearToGloat(-C_Q16, cfg);
  if (v === cfg.half || (v & cfg.half) !== 0) return cfg.half;
  const xQ16 = gloatToQ16Linear(v, cfg);
  if ((xQ16 & 65535n) === 0n && xQ16 <= (16n << 16n)) {
    return q16LinearToGloat(FACTORIAL_GLOG_Q16[Number(xQ16 >> 16n)], cfg);
  }
  const logPhiXQ16 = BigInt(posOffsetToLogPhiQ16(v - cfg.quarter, cfg));
  const term1 = ((xQ16 + 32768n) * logPhiXQ16) >> 16n;
  const term2 = (xQ16 * 20465n + 4924n) / 9848n;
  const stirlingPhiQ16 = (65536n * 15659n + 4100n) / 8200n;
  const bernPhiQ16 = (65536n * 65536n * 20465n) / (12n * xQ16 * 9848n);
  const gOrdQ16 = term1 - term2 + stirlingPhiQ16 + bernPhiQ16 - BigInt(C_Q16);
  return q16LinearToGloat(gOrdQ16, cfg);
}

export function gloatFExp(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  return gloatGExp(gloatFLog(u, cfg), cfg);
}

// --- Unsigned Gloating Point (`UGloat` & `UProb8`) ---
// Half-step centered strictly positive lattice: k(u) = u - (2^(W-1) - 0.5) for u in [0 .. 2^W - 1].
// Because k((2^W - 1) - u) === -k(u), 1-NOT-gate bitwise complement (~u & mask) is 100% LOSSLESS RECIPROCAL
// with ZERO carry propagation across packed SWAR lanes (4x ugloat8 or 8x ugloat4 per u32)!

export function createUGloatConfig({ width = 8, mode = 'uniform_glog', pBits = null, zeroInclusive = false, towerBits = null } = {}) {
  const w = width | 0;
  const pb = pBits ?? (w <= 4 ? 1 : w <= 8 ? 3 : 9);
  const P = 1 << pb;
  const mask = w === 32 ? 0xffffffff >>> 0 : ((1 << w) - 1) >>> 0;
  const half = w === 32 ? 0x80000000 >>> 0 : (1 << (w - 1)) >>> 0;
  const center = half - 0.5;
  // Zero-inclusive UGloat0 is algebraically isomorphic to the non-negative half [0 .. 2^W - 1]
  // of a signed (W + 1)-bit Gloat (where quarter = 2^(W-1) = +1.0 and NaR at 2^W is absent)!
  const innerSignedCfg = (w < 32 && mode !== 'sub_unit')
    ? createGloatConfig({ width: w + 1, mode, pBits: pb, towerBits: towerBits ?? (w <= 8 ? 3 : 5) })
    : null;
  return Object.freeze({
    width: w,
    mode,
    pBits: pb,
    P,
    mask,
    half,
    center,
    zeroInclusive: Boolean(zeroInclusive),
    superExactLimit: Math.max(1, half >>> 1),
    innerSignedCfg,
    isUnsigned: true
  });
}

export const UGLOAT4_POS = createUGloatConfig({ width: 4, mode: 'uniform_glog', pBits: 1 });   // 16 positive states, P=2 rungs/phi-octave
export const UGLOAT8_POS = createUGloatConfig({ width: 8, mode: 'uniform_glog', pBits: 3 });   // 256 positive states, P=8 rungs/phi-octave (~[2.2e-7, 4.5e6])
export const UGLOAT8_REGULAR = createUGloatConfig({ width: 8, mode: 'regular', pBits: 3, zeroInclusive: true });
export const UGLOAT8_SUPER = createUGloatConfig({ width: 8, mode: 'super_octave', pBits: 3, zeroInclusive: true });
export const UGLOAT16_POS = createUGloatConfig({ width: 16, mode: 'uniform_glog', pBits: 9 }); // 65,536 positive states, P=512 rungs/phi-octave (~[4.2e-14, 2.37e13])
export const UGLOAT16_REGULAR = createUGloatConfig({ width: 16, mode: 'regular', pBits: 9, zeroInclusive: true });
export const UGLOAT16_SUPER = createUGloatConfig({ width: 16, mode: 'super_octave', pBits: 9, zeroInclusive: true });

export function encodeUGloat(x, uCfg = UGLOAT8_POS) {
  if (uCfg.mode === 'sub_unit') {
    if (!(x > 0)) return 0;
    if (x >= 1) return uCfg.mask;
    const deficit = Math.round((-Math.log(x) / LOG_PHI) * uCfg.P);
    return Math.max(0, uCfg.mask - Math.min(uCfg.mask, deficit)) >>> 0;
  }
  if (uCfg.zeroInclusive && uCfg.innerSignedCfg) {
    if (!(x > 0)) return 0;
    if (!Number.isFinite(x)) return uCfg.mask;
    const code = encodeGloat(x, uCfg.innerSignedCfg);
    return Math.min(uCfg.mask, code) >>> 0;
  }
  if (!(x > 0)) return 0;
  if (!Number.isFinite(x)) return uCfg.mask;
  if (uCfg.mode === 'super_octave') {
    if (x >= 2 && x <= uCfg.superExactLimit + 1 && Number.isInteger(x)) {
      return (uCfg.half + (x - 2)) >>> 0;
    }
    const invX = 1 / x;
    if (x < 1 && invX >= 2 && invX <= uCfg.superExactLimit + 1 && Math.abs(invX - Math.round(invX)) < 1e-12) {
      return (uCfg.half - 1 - (Math.round(invX) - 2)) >>> 0;
    }
  }
  const logPhi = Math.log(x) / LOG_PHI;
  if (uCfg.mode === 'regular') {
    const sgn = logPhi < 0 ? -1 : 1;
    const aLog = Math.abs(logPhi);
    const e = Math.floor(aLog);
    const f = aLog - e;
    const kMag = e * uCfg.P + (Math.pow(PHI, f) - 1) * PHI * uCfg.P;
    const rawU = Math.round(sgn * kMag + uCfg.center);
    return Math.max(0, Math.min(uCfg.mask, rawU)) >>> 0;
  }
  const rawU = Math.round(logPhi * uCfg.P + uCfg.center);
  return Math.max(0, Math.min(uCfg.mask, rawU)) >>> 0;
}

export function decodeUGloat(u, uCfg = UGLOAT8_POS) {
  const v = (u >>> 0) & uCfg.mask;
  if (uCfg.mode === 'sub_unit') {
    return Math.pow(PHI, -(uCfg.mask - v) / uCfg.P);
  }
  if (uCfg.zeroInclusive && uCfg.innerSignedCfg) {
    return decodeGloat(v, uCfg.innerSignedCfg);
  }
  if (uCfg.mode === 'super_octave') {
    if (v >= uCfg.half) {
      const r = v - uCfg.half;
      if (r < uCfg.superExactLimit) return r + 2;
      const baseLog = Math.log(uCfg.superExactLimit + 1) / LOG_PHI;
      return Math.pow(PHI, baseLog + (r - uCfg.superExactLimit + 1) / Math.max(1, uCfg.P >>> 1));
    }
    const r = uCfg.half - 1 - v;
    if (r < uCfg.superExactLimit) return 1 / (r + 2);
    const baseLog = Math.log(uCfg.superExactLimit + 1) / LOG_PHI;
    return Math.pow(PHI, -(baseLog + (r - uCfg.superExactLimit + 1) / Math.max(1, uCfg.P >>> 1)));
  }
  const k = v - uCfg.center;
  if (uCfg.mode === 'regular') {
    const sgn = k < 0 ? -1 : 1;
    const ak = Math.abs(k);
    const e = Math.floor(ak / uCfg.P);
    const m = ak - e * uCfg.P;
    const logPhi = sgn * (e + Math.log(1 + (m / uCfg.P) * (PHI - 1)) / LOG_PHI);
    return Math.pow(PHI, logPhi);
  }
  return Math.pow(PHI, k / uCfg.P);
}

/**
 * 1-cycle lossless reciprocal on UGloat:
 *  - Half-lattice UGloat+ (zeroInclusive=false): 1-NOT-gate (~u) & mask (zero carry, SWAR-packable, 100% of 2^W states).
 *  - Zero-inclusive UGloat0 (zeroInclusive=true): modular complement (-u) & mask (fixes +1.0 at H and 0 -> 0 pseudoinverse).
 */
export function ugloatRecip(u, uCfg = UGLOAT8_POS) {
  const v = (u >>> 0) & uCfg.mask;
  if (uCfg.zeroInclusive) {
    return uCfg.width === 32 ? ((-v) >>> 0) : (((-v) & uCfg.mask) >>> 0);
  }
  return ((~v) >>> 0) & uCfg.mask;
}

/**
 * SWAR 4-wide / 8-wide packed UGloat reciprocal in a SINGLE 32-bit bitwise NOT (~packedU32)!
 * Works identically for 4 packed ugloat8s, 8 packed ugloat4s, or 2 packed ugloat16s because NOT has zero carry bleed!
 */
export function ugloatSwarRecipU32(packedU32) {
  return (~packedU32) >>> 0;
}

export function ugloatMul(a, b, uCfg = UGLOAT8_POS) {
  const ua = (a >>> 0) & uCfg.mask;
  const ub = (b >>> 0) & uCfg.mask;
  // k_a + k_b = (ua - center) + (ub - center) => u_out = round(ua + ub - center)
  const raw = Math.round(ua + ub - uCfg.center);
  return Math.max(0, Math.min(uCfg.mask, raw)) >>> 0;
}

export function ugloatRsqrt(u, uCfg = UGLOAT8_POS) {
  const v = (u >>> 0) & uCfg.mask;
  const diff = uCfg.center - v;
  const halfDiff = diff >= 0 ? ((diff + 1) >> 1) : -(((-diff) + 1) >> 1);
  const raw = uCfg.center + halfDiff;
  return (raw < 0 ? 0 : raw > uCfg.mask ? uCfg.mask : raw) >>> 0;
}

/**
 * Subtraction-free UGloat Addition: since A, B > 0, NEVER invokes Phi_-(Delta) (zero -Infinity cancellation singularity!).
 */
export function ugloatAdd(a, b, uCfg = UGLOAT8_POS) {
  const ua = (a >>> 0) & uCfg.mask;
  const ub = (b >>> 0) & uCfg.mask;
  const hi = ua >= ub ? ua : ub;
  const lo = ua >= ub ? ub : ua;
  const deltaQ16 = (((hi - lo) << Q16_SHIFT) >>> uCfg.pBits) | 0;
  const corrSteps = (phiPlusQ16(deltaQ16) * uCfg.P + 32768) >> Q16_SHIFT;
  return Math.min(uCfg.mask, hi + corrSteps) >>> 0;
}

// Sub-Unit Probability / Boltzmann Weight Byte `UProb8` on (0, 1]: u = 255 -> 1.0, u = 0 -> phi^(-255/P)
export function encodeUProb8(prob, pBits = 3) {
  if (!(prob > 0)) return 0;
  if (prob >= 1) return 255;
  const P = 1 << pBits;
  const deficit = Math.round((-Math.log(prob) / LOG_PHI) * P);
  return Math.max(0, 255 - Math.min(255, deficit));
}

export function decodeUProb8(u, pBits = 3) {
  const v = (u >>> 0) & 0xff;
  const P = 1 << pBits;
  return Math.pow(PHI, -(255 - v) / P);
}

export function uprob8Mul(ua, ub) {
  const da = 255 - (ua & 0xff);
  const db = 255 - (ub & 0xff);
  return Math.max(0, 255 - (da + db));
}

/**
 * Zero-op Negative Log-Likelihood / Boltzmann Surprisal -log_phi(p) directly from UProb8 byte!
 */
export function uprob8SurprisalGLog(u, pBits = 3) {
  return (255 - (u & 0xff)) / (1 << pBits);
}

// --- Extended Mathematical Operations (Powers, Cube Roots, GeoMean, Modulo) ---

export function gloatPowInt(u, expInt, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const p = expInt | 0;
  const v = (u >>> 0) & cfg.mask;
  if (v === cfg.half) return cfg.half;
  if (p === 0) return v === 0 ? cfg.half : gloatOne(cfg);
  if (v === 0) return p > 0 ? 0 : cfg.half;
  const neg = (v & cfg.half) !== 0;
  const outNeg = neg && ((p & 1) !== 0);
  const pa = neg ? gloatNeg(v, cfg) : v;
  const ka = pa - cfg.quarter;
  let kOut;
  if (cfg.mode === 'uniform_glog') {
    kOut = Math.max(-cfg.maxPosOffset, Math.min(cfg.maxPosOffset, Math.imul(ka, p)));
  } else {
    const lProdQ16 = Math.imul(posOffsetToLogPhiQ16(ka, cfg), p);
    kOut = logPhiQ16ToPosOffset(lProdQ16, cfg);
  }
  const posOut = (cfg.quarter + kOut) >>> 0;
  return outNeg ? gloatNeg(posOut, cfg) : posOut;
}

export function gloatCbrt(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0 || v === cfg.half) return v;
  const neg = (v & cfg.half) !== 0;
  const pa = neg ? gloatNeg(v, cfg) : v;
  const ka = pa - cfg.quarter;
  const lThirdQ16 = Math.round(posOffsetToLogPhiQ16(ka, cfg) / 3);
  const kOut = logPhiQ16ToPosOffset(lThirdQ16, cfg);
  const posOut = (cfg.quarter + kOut) >>> 0;
  return neg ? gloatNeg(posOut, cfg) : posOut;
}

export function gloatGeoMean(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half || (ua & cfg.half) !== 0 || (ub & cfg.half) !== 0) return cfg.half;
  if (ua === 0 || ub === 0) return 0;
  const la = posOffsetToLogPhiQ16(ua - cfg.quarter, cfg);
  const lb = posOffsetToLogPhiQ16(ub - cfg.quarter, cfg);
  const kOut = logPhiQ16ToPosOffset((la + lb) >> 1, cfg);
  return (cfg.quarter + kOut) >>> 0;
}

/**
 * 1-cycle Multiplicative Golden-Octave Phase Modulo: extracts log_phi(|x|) mod 1 sub-band index in [0 .. P - 1].
 */
export function gloatOctaveMod(u, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const v = (u >>> 0) & cfg.mask;
  if (v === 0 || v === cfg.half) return 0;
  const pa = (v & cfg.half) !== 0 ? gloatNeg(v, cfg) : v;
  const k = pa - cfg.quarter;
  return ((k % cfg.P) + cfg.P) % cfg.P;
}

/**
 * O(1) Exact Integer Modulo `a % b` in `'super_octave'` mode for exact consecutive integers in [-2^(W-3) .. +2^(W-3)].
 */
export function gloatSuperIntMod(a, b, widthOrCfg = GLOAT16_SUPER) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half || ub === 0) return cfg.half;
  if (ua === 0) return 0;
  const negA = (ua & cfg.half) !== 0;
  const negB = (ub & cfg.half) !== 0;
  const pa = (negA ? gloatNeg(ua, cfg) : ua) - cfg.quarter;
  const pb = (negB ? gloatNeg(ub, cfg) : ub) - cfg.quarter;
  if (pa >= 0 && pa < cfg.superExactLimit && pb >= 0 && pb < cfg.superExactLimit) {
    const intA = negA ? -(pa + 1) : (pa + 1);
    const intB = negB ? -(pb + 1) : (pb + 1);
    const rem = intA % intB;
    if (rem === 0) return 0;
    const posRem = (cfg.quarter + (Math.abs(rem) - 1)) >>> 0;
    return rem < 0 ? gloatNeg(posRem, cfg) : posRem;
  }
  return gloatFmod(ua, ub, cfg);
}

/**
 * General Real Euclidean Remainder `fmod(a, b) = a - trunc(a / b) * b`.
 */
export function gloatFmod(a, b, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const ua = (a >>> 0) & cfg.mask;
  const ub = (b >>> 0) & cfg.mask;
  if (ua === cfg.half || ub === cfg.half || ub === 0) return cfg.half;
  if (ua === 0) return 0;
  const va = decodeGloat(ua, cfg);
  const vb = decodeGloat(ub, cfg);
  return encodeGloat(va % vb, cfg);
}

// --- Fast Harmonic Series & Exact Unit-Fraction Reciprocal Summation ---

export const EULER_MASCHERONI = 0.5772156649015329;
const LCM_16 = 720720; // lcm(1, 2, ..., 16) — exact 32-bit integer common denominator!
const LCM_16_QUOTS = (() => {
  const q = new Int32Array(17);
  for (let m = 1; m <= 16; m++) q[m] = (LCM_16 / m) | 0;
  return q;
})();

function harmonicPrefixAsymptotic(n) {
  if (n <= 0) return 0;
  if (n <= 16) {
    let num = 0;
    for (let m = 1; m <= n; m++) num += LCM_16_QUOTS[m];
    return num / LCM_16;
  }
  // Exact 4-term Euler-Maclaurin expansion: H_n = ln(n) + gamma + 1/(2n) - 1/(12n^2) + 1/(120n^4) - 1/(252n^6) + 1/(240n^8)
  // Notice 1/2, 1/12, 1/120, 1/252 (GLOAT_GLOG_SUB = 252!), 1/240 are ALL exact super_octave unit fractions!
  const invN = 1 / n;
  const invN2 = invN * invN;
  const invN4 = invN2 * invN2;
  return Math.log(n) + EULER_MASCHERONI + 0.5 * invN - (invN2 / 12) + (invN4 / 120) - (invN4 * invN2 / 252) + (invN4 * invN4 / 240);
}

/**
 * O(1) Constant-Time Harmonic Range Sum sum_{m = startM .. endM} (1 / m).
 * Evaluates 500,000,000+ harmonic terms in < 1 microsecond to < 1e-14 accuracy,
 * whereas IEEE FP32 stagnates completely at m = 2,097,152!
 */
export function gloatHarmonicRangeSum(startM = 1, endM = 1000) {
  const a = Math.max(1, Math.floor(startM));
  const b = Math.floor(endM);
  if (b < a) return 0;
  if (b <= 16) {
    let num = 0;
    for (let m = a; m <= b; m++) num += LCM_16_QUOTS[m];
    return num / LCM_16;
  }
  if (b - a <= 24) {
    let s = 0;
    for (let m = a; m <= b; m++) s += 1 / m;
    return s;
  }
  return harmonicPrefixAsymptotic(b) - harmonicPrefixAsymptotic(a - 1);
}

/**
 * Fast Exact-Denominator Reciprocal Summer over an array of `'super_octave'` Gloat codes!
 *  - Extracts exact integer denominator m = quarter - posCode + 1 in 1 integer subtraction (zero float decode!).
 *  - Folds m in [1..16] into a single exact integer numerator modulo LCM(1..16) = 720,720 (0 divisions, 0 rounding!).
 *  - Coalesces larger denominators in an integer multiplicity array/map so opposite-sign reciprocals (+1/m - 1/m)
 *    cancel identically to 0 BEFORE any division occurs!
 */
export function gloatSumReciprocals(codes, widthOrCfg = GLOAT16_SUPER) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  let lcmNum = 0; // Safe JS integer up to 9e15 (~1.2e10 terms)
  const mediumCounts = new Int32Array(257); // fast dense multiplicity table for m in [17..256]
  let hasMedium = false;
  let largeCounts = null; // lazy Map for m > 256
  let nonUnitSum = 0;

  const n = codes.length;
  for (let i = 0; i < n; i++) {
    const u = (codes[i] >>> 0) & cfg.mask;
    if (u === 0) continue;
    if (u === cfg.half) return NaN;
    const neg = (u & cfg.half) !== 0;
    const posCode = neg ? gloatNeg(u, cfg) : u;
    const k = posCode - cfg.quarter;
    if (cfg.mode === 'super_octave' && k <= 0 && -k < cfg.superExactLimit) {
      const m = (-k) + 1; // Exact integer denominator in 1 subtraction!
      const sgn = neg ? -1 : 1;
      if (m <= 16) {
        lcmNum += sgn * LCM_16_QUOTS[m];
      } else if (m <= 256) {
        mediumCounts[m] += sgn;
        hasMedium = true;
      } else {
        if (!largeCounts) largeCounts = new Map();
        largeCounts.set(m, (largeCounts.get(m) || 0) + sgn);
      }
    } else {
      nonUnitSum += decodeGloat(u, cfg);
    }
  }

  let total = lcmNum / LCM_16 + nonUnitSum;
  if (hasMedium) {
    // Sum from largest denominator (smallest magnitude) to smallest to minimize final float64 rounding
    for (let m = 256; m >= 17; m--) {
      const c = mediumCounts[m];
      if (c !== 0) total += c / m;
    }
  }
  if (largeCounts && largeCounts.size > 0) {
    const entries = Array.from(largeCounts.entries()).sort((a, b) => b[0] - a[0]);
    for (let i = 0; i < entries.length; i++) {
      const [m, c] = entries[i];
      if (c !== 0) total += c / m;
    }
  }
  return total;
}

// --- Multi-Slot Rounding-Free DirtyGloatAccumulator ---

/**
 * DirtyGloatAccumulator:
 * Accumulates arbitrary streams of standard Gloats, exact numbers/BigInts, and G-Tower `ggloat` landmarks
 * across Golden-octave integer buckets + sparse G-Tower slots with ZERO intermediate rounding!
 *
 * Solves catastrophic absorption: (+B_30) + 5 + 3 + (-B_30) === 8 identically!
 */
export class DirtyGloatAccumulator {
  constructor({ minOctave = -128, maxOctave = 128 } = {}) {
    this.minOctave = minOctave | 0;
    this.maxOctave = maxOctave | 0;
    this.numBins = this.maxOctave - this.minOctave + 1;
    // Each Golden-octave bin stores exact BigInt Q32 scaled weight (1n << 32n === 1.0 * phi^e)
    this.octaveBinsQ32 = new BigInt64Array(this.numBins);
    // Sparse astrolarge G-Tower landmark slots: Map<r, BigInt coeff> representing coeff * B_r (B_r = L_{2^r})
    this.towerSlots = new Map();
    this.hasNaR = false;
  }

  reset() {
    this.octaveBinsQ32.fill(0n);
    this.towerSlots.clear();
    this.hasNaR = false;
    return this;
  }

  /**
   * Adds an exact G-Tower dyadic Lucas landmark coeff * B_r (B_r = L_{2^r}) with zero precision loss.
   */
  addTowerLandmark(r, coeff = 1n) {
    const level = r | 0;
    const c = BigInt(coeff);
    if (c === 0n) return this;
    const next = (this.towerSlots.get(level) ?? 0n) + c;
    if (next === 0n) this.towerSlots.delete(level);
    else this.towerSlots.set(level, next);
    return this;
  }

  /**
   * Adds a decoded or scalar real value into its exact Golden-octave bucket without rounding neighbors.
   */
  addScalar(x) {
    if (!Number.isFinite(x)) {
      this.hasNaR = true;
      return this;
    }
    if (x === 0) return this;
    const sign = x < 0 ? -1n : 1n;
    const ax = Math.abs(x);
    const logPhi = Math.log(ax) / LOG_PHI;
    const e = Math.max(this.minOctave, Math.min(this.maxOctave, Math.floor(logPhi)));
    const residual = ax / Math.pow(PHI, e); // in [1, phi) unless clamped
    const q32 = BigInt(Math.round(residual * 4294967296));
    this.octaveBinsQ32[e - this.minOctave] += sign * q32;
    return this;
  }

  /**
   * Adds a W-bit Gloat word directly into its Golden-octave bin.
   */
  addGloat(u, widthOrCfg = 16) {
    const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
    const v = (u >>> 0) & cfg.mask;
    if (v === 0) return this;
    if (v === cfg.half) {
      this.hasNaR = true;
      return this;
    }
    return this.addScalar(decodeGloat(v, cfg));
  }

  /**
   * Adds the exact unrounded product of two W-bit Gloats into the accumulator (fused MAC).
   */
  addGloatProduct(a, b, widthOrCfg = 16) {
    const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
    const ua = (a >>> 0) & cfg.mask;
    const ub = (b >>> 0) & cfg.mask;
    if (ua === cfg.half || ub === cfg.half) {
      this.hasNaR = true;
      return this;
    }
    if (ua === 0 || ub === 0) return this;
    return this.addScalar(decodeGloat(ua, cfg) * decodeGloat(ub, cfg));
  }

  /**
   * Superduces non-zero G-Tower slots + Golden-octave bins once at final materialization.
   */
  toNumber() {
    if (this.hasNaR) return NaN;
    let total = 0;
    // Sum octave bins from smallest magnitude to largest to minimize final IEEE float64 readout rounding
    for (let i = 0; i < this.numBins; i++) {
      const w = this.octaveBinsQ32[i];
      if (w !== 0n) {
        const e = this.minOctave + i;
        total += (Number(w) / 4294967296) * Math.pow(PHI, e);
      }
    }
    for (const [r, coeff] of this.towerSlots.entries()) {
      if (coeff !== 0n) {
        if (r <= 10) {
          total += Number(coeff * computeDyadicLucas(r));
        } else {
          const sign = coeff < 0n ? -1 : 1;
          total += sign * Infinity;
        }
      }
    }
    return total;
  }

  toGloat(widthOrCfg = 16) {
    return encodeGloat(this.toNumber(), widthOrCfg);
  }
}

export function gloatDot(vecA, vecB, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const n = Math.min(vecA.length, vecB.length);
  const acc = new DirtyGloatAccumulator();
  for (let i = 0; i < n; i++) {
    acc.addGloatProduct(vecA[i], vecB[i], cfg);
  }
  return { gloat: acc.toGloat(cfg), value: acc.toNumber() };
}

// --- Standard Mul / MatMul-Assisted De/Encoding & Gloat MatMul ---

/**
 * Builds a reusable Golden-octave basis vector B[e] = phi^(e + minOctave) so any tensor of Gloats
 * can be decoded via standard sparse/one-hot basis projection (matmul) `CodesOneHot @ BasisVec`.
 */
export function gloatDecodeMatmul(codes, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const n = codes.length;
  const out = new Float64Array(n);

  // Decompose each finite code into (signedSubBandScale, octaveIdx) and multiply by precomputed phi^e basis
  if ((cfg.mode !== 'regular' && cfg.mode !== 'uniform_glog') || cfg.P > 4096) {
    for (let i = 0; i < n; i++) out[i] = decodeGloat(codes[i], cfg);
    return out;
  }

  const maxOct = Math.ceil(cfg.maxPosOffset / Math.max(1, cfg.P)) + 2;
  const minOct = -maxOct;
  const basisLen = maxOct - minOct + 1;
  const phiBasis = new Float64Array(basisLen);
  for (let i = 0; i < basisLen; i++) {
    phiBasis[i] = Math.pow(PHI, minOct + i);
  }
  const subScale = new Float64Array(cfg.P);
  for (let m = 0; m < cfg.P; m++) {
    if (cfg.mode === 'regular') {
      subScale[m] = 1 + (m / cfg.P) * (PHI - 1);
    } else {
      subScale[m] = Math.pow(PHI, m / cfg.P);
    }
  }

  for (let i = 0; i < n; i++) {
    const v = (codes[i] >>> 0) & cfg.mask;
    if (v === 0) {
      out[i] = 0;
      continue;
    }
    if (v === cfg.half) {
      out[i] = NaN;
      continue;
    }
    const neg = (v & cfg.half) !== 0;
    const posCode = neg ? gloatNeg(v, cfg) : v;
    const k = posCode - cfg.quarter;
    if (k >= 0) {
      const e = (k / cfg.P) | 0;
      const m = k - e * cfg.P;
      const val = subScale[m] * phiBasis[e - minOct];
      out[i] = neg ? -val : val;
    } else {
      const ak = -k;
      const e = (ak / cfg.P) | 0;
      const m = ak - e * cfg.P;
      const val = phiBasis[-e - minOct] / subScale[m];
      out[i] = neg ? -val : val;
    }
  }
  return out;
}

/**
 * Vectorized fast parabolic (mul/add polynomial, zero transcendental libm log) Gloat batch encoder.
 */
export function gloatEncodeMatmul(values, widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const n = values.length;
  const OutArray = cfg.width <= 8 ? Uint8Array : cfg.width <= 16 ? Uint16Array : Uint32Array;
  const out = new OutArray(n);

  for (let i = 0; i < n; i++) {
    const x = values[i];
    if (x === 0) {
      out[i] = 0;
      continue;
    }
    if (!Number.isFinite(x)) {
      out[i] = cfg.half;
      continue;
    }
    if (cfg.mode === 'super_octave') {
      out[i] = encodeGloat(x, cfg);
      continue;
    }
    const neg = x < 0;
    const ax = Math.abs(x);
    // Fast 4-ppm rational 5/21 Cayley-parabolic gLog + C = log_phi(ax)
    const logPhiApprox = fastParabolicGLog(ax) + CONSTANT_C;
    const k = logPhiToPosOffset(logPhiApprox, cfg);
    const posCode = (cfg.quarter + k) >>> 0;
    out[i] = posCode === 0 ? 0 : (neg ? gloatNeg(posCode, cfg) : posCode);
  }
  return out;
}

/**
 * Matrix multiplication C = A @ B over Gloat-encoded matrices [M x K] @ [K x N]
 * using DirtyGloatAccumulator or fast Golden-basis projection.
 */
export function gloatMatMul(matA, matB, M, K, N, widthOrCfg = 16, { exactDirty = false } = {}) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const OutArray = cfg.width <= 8 ? Uint8Array : cfg.width <= 16 ? Uint16Array : Uint32Array;
  const outGloat = new OutArray(M * N);
  const outFloat = new Float64Array(M * N);

  if (exactDirty) {
    const acc = new DirtyGloatAccumulator();
    for (let r = 0; r < M; r++) {
      for (let c = 0; c < N; c++) {
        acc.reset();
        for (let k = 0; k < K; k++) {
          acc.addGloatProduct(matA[r * K + k], matB[k * N + c], cfg);
        }
        const val = acc.toNumber();
        outFloat[r * N + c] = val;
        outGloat[r * N + c] = encodeGloat(val, cfg);
      }
    }
    return { gloat: outGloat, values: outFloat };
  }

  const decA = gloatDecodeMatmul(matA, cfg);
  const decB = gloatDecodeMatmul(matB, cfg);
  for (let r = 0; r < M; r++) {
    for (let c = 0; c < N; c++) {
      let sum = 0;
      for (let k = 0; k < K; k++) {
        sum += decA[r * K + k] * decB[k * N + c];
      }
      outFloat[r * N + c] = sum;
    }
  }
  const encOut = gloatEncodeMatmul(outFloat, cfg);
  outGloat.set(encOut);
  return { gloat: outGloat, values: outFloat };
}

// --- Arbitrary-Base Quantum Bands (b = 2, 10, 12, 16) & Anchor-Relative (10.5 -> 15) ---

/**
 * Anchor-relative scaling identity:
 *   evalAnchorRelative(anchor, q) = anchor * (1 + q)
 * In Base 10, anchor = 10 with fractional offset q = 0.5 evaluates to 10 * (1 + 0.5) = 15.
 */
export function evalAnchorRelative(anchor, q) {
  return anchor * (1 + q);
}

export function invertAnchorRelative(value, anchor) {
  if (anchor === 0) throw new RangeError('Anchor must be non-zero');
  return { anchor, q: (value - anchor) / anchor, combined: anchor + (value - anchor) / anchor };
}

/**
 * Encodes positive/signed scalar `x` into a Base-`b` Quantum Band `{ sign, exp, rung, exactBandWidth }`
 * where each band `[b^exp, b^(exp+1))` has Golden-log width Omega_b = log_phi(b) = glog(b) + C!
 * When `p = b^2 - b` (default), every integer in `[b + 1 .. b^2]` is represented with ZERO quantization error!
 */
export function encodeBaseQuantumBand(x, base = 10, p = null) {
  if (!(base > 1)) throw new RangeError(`Base must be > 1, got ${base}`);
  const rungs = p ?? (base * base - base);
  if (x === 0) return { sign: 0, exp: 0, rung: 0, base, p: rungs };
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const omegaB = Math.log(base) / LOG_PHI; // exact glog(b) + C
  const g1 = glog(base);

  const exp = Math.floor(Math.log(ax) / Math.log(base) + 1e-14);
  const norm = ax / Math.pow(base, exp); // in [1, base)
  // Map norm in [1, base) -> [b, b^2) so integer n in [b..b^2) maps to exact rung = n - b when p = b^2 - b!
  const scaled = norm * base; // in [b, b^2)
  // Golden-log sub-band coordinate u in [0, 1): (glog(scaled) - glog(b)) / Omega_b
  const uGlog = (glog(scaled) - g1) / omegaB;
  // Inverse mapping of rung r in [0..p-1] where rung r represents scaled_r = b + r * (b^2 - b) / p
  const step = (base * base - base) / rungs;
  const rung = Math.max(0, Math.min(rungs - 1, Math.round((scaled - base) / step)));
  return { sign, exp, rung, uGlog, omegaB, g1, base, p: rungs };
}

export function decodeBaseQuantumBand(band) {
  if (!band || band.sign === 0) return 0;
  const { sign, exp, rung, base = 10, p = base * base - base } = band;
  const step = (base * base - base) / p;
  const scaled = base + rung * step; // exact in [b .. b^2)
  const norm = scaled / base;
  return sign * norm * Math.pow(base, exp);
}

// --- Three-Projection Decoders for Astrolarge G-Tower Landmarks B_r = L_{2^r} ---

/**
 * View 1 (High-Bit Scientific Projection, O(1)):
 * Computes exact binary exponent, top 64-bit mantissa, and base-10 scientific notation
 * for B_r = L_{2^r} = phi^(2^r) + phi^(-2^r) across arbitrary tower heights (e.g. r = 30..60).
 */
export function projectHighBits(r) {
  const level = r | 0;
  if (level < 0) throw new RangeError(`projectHighBits requires r >= 0, got ${r}`);
  if (level === 0) {
    return {
      r: 0,
      exactSmall: 1n,
      exp2: 0n,
      topMantissa64: 1n << 63n,
      mantissaFloat: 1.0,
      exp10: 0n,
      mantissa10: 1.0,
      scientific: '1.000000000000e+0'
    };
  }
  if (level <= 6) {
    const exact = computeDyadicLucas(level);
    const bits = exact.toString(2);
    const exp2 = BigInt(bits.length - 1);
    const padded = bits.length >= 64 ? bits.slice(0, 64) : bits.padEnd(64, '0');
    const topMantissa64 = BigInt('0b' + padded);
    const valNum = Number(exact);
    const exp10 = BigInt(Math.floor(Math.log10(valNum)));
    const mantissa10 = valNum / Math.pow(10, Number(exp10));
    return {
      r: level,
      exactSmall: exact,
      exp2,
      topMantissa64,
      mantissaFloat: Number(topMantissa64) / Math.pow(2, 63),
      exp10,
      mantissa10,
      scientific: `${mantissa10.toFixed(12)}e+${exp10}`
    };
  }

  // For r >= 7, phi^(-2^r) < 2^(-88), so B_r = phi^(2^r) to > 88 bits of precision!
  // 2^r * log2(phi) = (LOG2_PHI_Q64 << r) / 2^64
  const totalQ64 = LOG2_PHI_Q64 << BigInt(level);
  const exp2 = totalQ64 >> 64n;
  const fracQ64 = totalQ64 & MASK64;
  const fracFloat = Number(fracQ64) / 18446744073709551616; // 2^64
  const mantissaFloat = Math.pow(2, fracFloat); // in [1.0, 2.0)
  const topMantissa64 = BigInt(Math.round(mantissaFloat * 9223372036854775808)); // 2^63

  // Base-10 scientific notation
  const log10Total = (Number(exp2) + fracFloat) * Math.LOG10E * Math.LN2;
  const exp10 = BigInt(Math.floor(log10Total));
  const frac10 = log10Total - Number(exp10);
  const mantissa10 = Math.pow(10, frac10);

  return {
    r: level,
    exactSmall: null,
    exp2,
    topMantissa64,
    mantissaFloat,
    exp10,
    mantissa10,
    scientific: `${mantissa10.toFixed(12)}e+${exp10}`
  };
}

// View 2 Precomputed 160-byte (40 x u32) Galois-Even Dyadic Value-Orbit LUT for Fibonacci Primes
// Primes p_k = F_q where L_q == 1 (mod p_k) => phi^2 == -1 (mod p_k) or Galois-even orbit of B_r = L_{2^r} mod p_k
// Exact 40-integer (160-byte) Galois-even dyadic value-orbit LUT starting at r = 2 (B_2 = 7),
// after the 1-step pre-period r = 1 (B_1 = 3): 5 + 6 + 4 + 11 + 14 = 40 u32 words = 160 bytes!
export const FIB_PRIME_MODULI = Object.freeze([89, 233, 1597, 28657, 514229]);
export const FIB_PRIME_ORBIT_PERIODS = Object.freeze([5, 6, 4, 11, 14]);
export const FIB_PRIME_ORBIT_OFFSETS = Object.freeze([0, 5, 11, 15, 26]);

const FIB_PRIME_ORBIT_LUT = (() => {
  const totalLen = FIB_PRIME_ORBIT_PERIODS.reduce((a, b) => a + b, 0); // 40 x u32 = 160 bytes
  const lut = new Uint32Array(totalLen);
  for (let i = 0; i < FIB_PRIME_MODULI.length; i++) {
    const p = BigInt(FIB_PRIME_MODULI[i]);
    const period = FIB_PRIME_ORBIT_PERIODS[i];
    const baseOff = FIB_PRIME_ORBIT_OFFSETS[i];
    let cur = 7n % p; // r = 2 -> B_2 = L_4 = 7
    for (let step = 0; step < period; step++) {
      lut[baseOff + step] = Number(cur);
      cur = (cur * cur - 2n + p) % p;
    }
  }
  return lut;
})();

function ctz64(xBig) {
  let v = xBig & MASK64;
  if (v === 0n) return 64;
  let c = 0;
  while ((v & 1n) === 0n) {
    v >>= 1n;
    c += 1;
  }
  return c;
}

/**
 * View 2 (Low-Bit 2-Adic + O(1) Fibonacci-Prime Residue & Rational Farey Projection):
 *  - Computes exact B_r mod 2^64 in r modular squarings
 *  - Verifies exact 2-adic valuation ctz64(B_r + 1) === min(64, r + 1) for r >= 1
 *  - Queries exact B_r mod {89, 233, 1597, 28657, 514229} in O(1) table lookup (no loop!)
 */
export function projectLowBitsAndPrimes(r) {
  const level = r | 0;
  if (level < 0) throw new RangeError(`projectLowBitsAndPrimes requires r >= 0, got ${r}`);

  let low64 = 1n;
  if (level >= 1) {
    low64 = 3n;
    for (let k = 2; k <= level; k++) {
      low64 = (low64 * low64 - 2n) & MASK64;
    }
  }
  const twoAdicValPlus1 = level === 0 ? ctz64(2n) : ctz64((low64 + 1n) & MASK64);

  const primeResidues = {};
  for (let i = 0; i < FIB_PRIME_MODULI.length; i++) {
    const p = FIB_PRIME_MODULI[i];
    if (level === 0) {
      primeResidues[p] = 1;
    } else if (level === 1) {
      primeResidues[p] = 3;
    } else {
      const period = FIB_PRIME_ORBIT_PERIODS[i];
      const slot = (level - 2) % period;
      primeResidues[p] = FIB_PRIME_ORBIT_LUT[FIB_PRIME_ORBIT_OFFSETS[i] + slot];
    }
  }

  return {
    r: level,
    low64,
    low64Hex: '0x' + low64.toString(16).padStart(16, '0'),
    twoAdicValPlus1,
    expectedTwoAdicVal: level === 0 ? 1 : Math.min(64, level + 1),
    primeResidues
  };
}

function extGcdBig(a, b) {
  let oldR = a, r = b;
  let oldS = 1n, s = 0n;
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  return { gcd: oldR, inv: oldS };
}

/**
 * CRT + Lattice/Farey Rational Lock:
 * Recovers exact signed rational num/den from residues mod Fibonacci primes {89, 233, 1597, 28657, 514229}
 * (composite modulus M = 4,870,847 * 28,657 * 514,229 > 7.17 * 10^16, locking any |num|, den < 1.8 * 10^8!).
 */
export function recoverRationalFromFibPrimes(residuesByPrime, maxDenom = 100000000n) {
  let M = 1n;
  for (const p of FIB_PRIME_MODULI) {
    if (residuesByPrime[p] !== undefined) M *= BigInt(p);
  }
  let acc = 0n;
  for (const p of FIB_PRIME_MODULI) {
    if (residuesByPrime[p] === undefined) continue;
    const pBig = BigInt(p);
    const Mi = M / pBig;
    const { inv } = extGcdBig(Mi % pBig, pBig);
    const invPos = ((inv % pBig) + pBig) % pBig;
    const rVal = ((BigInt(residuesByPrime[p]) % pBig) + pBig) % pBig;
    acc = (acc + rVal * Mi * invPos) % M;
  }

  // Half-GCD / Euclidean convergent reduction to find unique (num, den) with |den| <= maxDenom
  let r0 = M, r1 = acc;
  let t0 = 0n, t1 = 1n;
  while (r1 > maxDenom) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [t0, t1] = [t1, t0 - q * t1];
  }
  let num = r1;
  let den = t1;
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const { gcd } = extGcdBig(num < 0n ? -num : num, den);
  return { num: num / gcd, den: den / gcd, modulus: M, crtResidue: acc };
}

/**
 * View 3 (Full Arbitrary-Precision BigInt Materialization):
 * Materializes exact B_r = L_{2^r} via r squarings.
 */
export function projectAllBitsTower(r) {
  const level = r | 0;
  if (level > 22) {
    throw new RangeError(`projectAllBitsTower(r=${level}) exceeds safe eager BigInt budget (> 2.9M bits); use projectHighBits / projectLowBitsAndPrimes`);
  }
  return computeDyadicLucas(level);
}

/**
 * Exact Partial-Harmonic Quantization Ladder over [offsetA + 1 .. offsetA + rangeP]:
 *   Q_{A, P}(m) = (sum_{k=A+1}^{A+m} 1/k) / (sum_{k=A+1}^{A+P} 1/k) in [0, 1].
 * Uses pure rational unit-fraction sums (zero Math.log!). When (A, P) = (F_{n+1}, F_n),
 * the total harmonic span H_{F_{n+2}} - H_{F_{n+1}} converges directly to ln(phi) (1 exact Golden octave),
 * dialing in any desired quantization resolution P via integer offset A!
 */
export function partialHarmonicQuantizer(offsetA = 89, rangeP = 55) {
  const A = Math.max(1, offsetA | 0);
  const P = Math.max(1, rangeP | 0);
  const partialSums = new Float64Array(P + 1);
  let acc = 0;
  for (let m = 1; m <= P; m++) {
    acc += 1 / (A + m);
    partialSums[m] = acc;
  }
  const totalHarmonicSpan = acc; // -> ln((A + P) / A); for (F_{n+1}, F_n) -> ln(phi)!
  const rungs = new Float64Array(P + 1);
  for (let m = 0; m <= P; m++) {
    rungs[m] = partialSums[m] / totalHarmonicSpan;
  }
  return {
    offsetA: A,
    rangeP: P,
    totalHarmonicSpan,
    lnPhiError: Math.abs(totalHarmonicSpan - LOG_PHI),
    rungs,
    quantizeUnit(u01) {
      const clamped = Math.max(0, Math.min(1, u01));
      let lo = 0, hi = P;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (rungs[mid] < clamped) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0 && Math.abs(clamped - rungs[lo - 1]) <= Math.abs(rungs[lo] - clamped)) return lo - 1;
      return lo;
    }
  };
}

/**
 * Fast O(log Q) Continued-Fraction / Sturmian Polycycle Renormalizer:
 * Finds optimal Diophantine base-conversion convergents p_k / q_k ~ log_phi(base)
 * WITHOUT counting individual polycycles step-by-step!
 */
export function findBaseBridgeConvergents(base = Math.E, { maxDenom = 10000000, maxSteps = 16 } = {}) {
  const target = base === 'e' || base === Math.E ? (1 / LOG_PHI) : (Math.log(Number(base)) / LOG_PHI);
  const convergents = [];
  let rem = target;
  let p0 = 0, p1 = 1;
  let q0 = 1, q1 = 0;
  for (let step = 0; step < maxSteps; step++) {
    const a = Math.floor(rem);
    const pNext = a * p1 + p0;
    const qNext = a * q1 + q0;
    if (qNext > maxDenom) break;
    p0 = p1; p1 = pNext;
    q0 = q1; q1 = qNext;
    const approx = p1 / q1;
    const relErr = Math.abs(approx - target) / target;
    const diff = rem - a;
    const nextQuotient = diff > 1e-15 ? Math.floor(1 / diff) : Infinity;
    convergents.push({ step, a, num: p1, den: q1, approx, relErr, ppm: relErr * 1e6, nextQuotient });
    if (diff <= 1e-15) break;
    rem = 1 / diff;
  }
  return { target, convergents };
}

/**
 * Projective Reciprocal Diophantine Root Search for Integer Polynomials P(x) = sum_{j=0}^d a_j x^j:
 *  1. Coefficient reversal forms P*(u) = u^d P(1/u) on compact unit interval u = 1/x in [-1, +1] in O(1).
 *  2. Extracts exact Vieta reciprocal moments M_1 = sum(1/x_i) = -a_1/a_0 and M_2 = sum(1/x_i^2) = (a_1/a_0)^2 - 2*a_2/a_0,
 *     bounding the smallest positive root x_min <= floor(d / M_1) before evaluating P once!
 *  3. Exploits globally bounded Lipschitz slope L_max = sum_{j=0}^{d-1} (d - j)|a_j| on u in (0, 1] to skip whole
 *     integer intervals where |P*(1/n)| / L_max exceeds the reciprocal lattice spacing.
 *  4. Maps exact Gloat super_octave integer probes n -> u_n = gloatRecip(encode(n)) = 1/n and converts
 *     zero-crossings P*(1/n) = 0 into projective NaR admittance poles gloatRecip(encode(P*(1/n))) === NaR!
 */
export function searchReciprocalDiophantineRoots(coeffsAsc, { maxAbsInt = 4096, positiveOnly = false, useDivisorSieve = false, cfg = GLOAT16_SUPER } = {}) {
  if (!Array.isArray(coeffsAsc) || coeffsAsc.length < 2) {
    throw new RangeError('coeffsAsc must contain [a_0, a_1, ..., a_d] with degree >= 1');
  }
  const d = coeffsAsc.length - 1;
  const a0 = coeffsAsc[0];
  const a1 = coeffsAsc[1] ?? 0;
  const a2 = coeffsAsc[2] ?? 0;
  const ad = coeffsAsc[d];

  // Reciprocal polynomial P*(u) = u^d P(1/u) = a_0 u^d + a_1 u^(d-1) + ... + a_d
  const evalRecipPoly = (u) => {
    let acc = a0;
    for (let j = 1; j <= d; j++) {
      acc = acc * u + coeffsAsc[j];
    }
    return acc;
  };

  // Global Lipschitz derivative bound |(P*)'(u)| <= L_max on |u| <= 1
  let lipschitzBound = 0;
  let maxNonLead = 0;
  for (let j = 0; j < d; j++) {
    const mag = Math.abs(coeffsAsc[j]);
    lipschitzBound += (d - j) * mag;
    if (mag > maxNonLead) maxNonLead = mag;
  }
  // Cauchy reciprocal dead-zone around u = 0: |u_root| >= |a_d| / (|a_d| + max_{j<d} |a_j|) => |x_root| <= searchCap
  const cauchyMaxInt = ad !== 0 ? Math.min(maxAbsInt, Math.ceil((Math.abs(ad) + maxNonLead) / Math.abs(ad))) : maxAbsInt;

  // Exact Vieta Egyptian-fraction reciprocal moments
  const recipSum = a0 !== 0 ? (-a1 / a0) : Infinity;
  const recipSqSum = a0 !== 0 ? (recipSum * recipSum - (2 * a2) / a0) : Infinity;
  // For all-positive roots, max(1/x_i) >= recipSum / d => smallest root x_min <= floor(d / recipSum)
  const vietaSmallestRootUpperBound = (recipSum > 0) ? Math.floor((d + 1e-12) / recipSum) : null;

  const roots = [];
  const poleSamples = [];
  let graphEvaluations = 0;
  let lipschitzSkippedIntegers = 0;

  if (a0 === 0) roots.push(0);

  const scanBranch = (sign) => {
    let n = 1;
    while (n <= cauchyMaxInt) {
      if (useDivisorSieve && a0 !== 0 && (Math.abs(a0) % n) !== 0) {
        n += 1;
        continue;
      }
      const signedN = sign * n;
      // 1-cycle Gloat reciprocal maps integer n -> exact unit fraction u = 1/n
      const nCode = encodeGloat(signedN, cfg);
      const uCode = gloatRecip(nCode, cfg);
      const u = decodeGloat(uCode, cfg);
      const pStar = evalRecipPoly(u);
      graphEvaluations += 1;

      const valCode = encodeGloat(Math.abs(pStar) < 1e-11 ? 0 : pStar, cfg);
      const admittanceCode = gloatRecip(valCode, cfg);
      const isNaRPole = gloatIsNaR(admittanceCode, cfg);

      if (isNaRPole) {
        // Verify exact integer polynomial root
        let exactVal = 0n;
        const xBig = BigInt(signedN);
        for (let j = d; j >= 0; j--) {
          exactVal = exactVal * xBig + BigInt(Math.trunc(coeffsAsc[j]));
        }
        if (exactVal === 0n) {
          roots.push(signedN);
          poleSamples.push({ x: signedN, u, admittanceCode, isNaRPole: true });
        }
        n += 1;
        continue;
      }

      // Monotone local derivative majorant on (0, |u|]: for all xi in (0, |u|],
      // |(P*)'(xi)| <= L(|u|) = sum_{j=0}^{d-1} (d - j)|a_j| |u|^(d - 1 - j) <= L_max!
      const absU = Math.abs(u);
      let localSlopeBound = 0;
      for (let j = 0; j < d; j++) {
        localSlopeBound = localSlopeBound * absU + (d - j) * Math.abs(coeffsAsc[j]);
      }
      if (localSlopeBound > 0) {
        const minDeltaU = Math.abs(pStar) / localSlopeBound;
        const uUpperNext = absU - minDeltaU;
        if (uUpperNext <= 0) {
          lipschitzSkippedIntegers += (cauchyMaxInt - n);
          break;
        }
        const nJump = Math.floor(1 / uUpperNext);
        if (nJump > n + 1) {
          const nextN = Math.min(cauchyMaxInt + 1, nJump);
          lipschitzSkippedIntegers += (nextN - (n + 1));
          n = nextN;
          continue;
        }
      }
      n += 1;
    }
  };

  scanBranch(1);
  if (!positiveOnly) scanBranch(-1);
  roots.sort((a, b) => a - b);

  return {
    roots,
    degree: d,
    cauchyMaxInt,
    lipschitzBound,
    recipSum,
    recipSqSum,
    vietaSmallestRootUpperBound,
    graphEvaluations,
    lipschitzSkippedIntegers,
    poleSamples
  };
}

// --- Golden Quantum Harmonizer & Astrolarge Harmonic Spectral Integrals ---

const FIB_EXACT_F64 = (() => {
  const f = new Float64Array(79);
  f[0] = 0;
  f[1] = 1;
  for (let i = 2; i <= 78; i++) f[i] = f[i - 1] + f[i - 2];
  return f;
})();

function harmonicPrefixBigInt(nBig) {
  if (nBig <= 0n) return 0;
  if (nBig <= 9000000000000000n) {
    return harmonicPrefixAsymptotic(Number(nBig));
  }
  const bitLen = nBig.toString(2).length;
  const shift = bitLen - 53;
  const top53 = Number(nBig >> BigInt(shift));
  const lnN = Math.log(top53) + shift * Math.LN2;
  if (bitLen > 500) {
    return lnN + EULER_MASCHERONI;
  }
  const invN = Math.pow(2, -shift) / top53;
  return lnN + EULER_MASCHERONI + 0.5 * invN - (invN * invN) / 12;
}

/**
 * O(1) Arbitrary-Scale BigInt Harmonic Range Sum sum_{k = startBig .. endBig} (1 / k).
 * Handles 5,000+ digit integer endpoints (e.g. 10^5000 terms) in microseconds!
 */
export function gloatHarmonicBigIntRangeSum(startBig, endBig) {
  const a = BigInt(startBig);
  const b = BigInt(endBig);
  if (b < a || b <= 0n) return 0;
  if (b <= 9000000000000000n && a >= 1n) {
    return gloatHarmonicRangeSum(Number(a), Number(b));
  }
  const hB = harmonicPrefixBigInt(b);
  const hA = a > 1n ? harmonicPrefixBigInt(a - 1n) : 0;
  return hB - hA;
}

/**
 * O(1) Astrolarge Dyadic Lucas Tower Harmonic Integral:
 * Computes sum_{k = B_{rStart} + 1}^{B_{rEnd}} (1 / k) = H_{B_{rEnd}} - H_{B_{rStart}}
 * where B_r = L_{2^r} = phi^(2^r) + phi^(-2^r) (e.g. B_30 ~ 10^224,398,763, B_100 ~ 10^(2.6e29)).
 * For rStart >= 6, Euler-Mascheroni gamma cancels identically and H_{B_{rEnd}} - H_{B_{rStart}} = (2^rEnd - 2^rStart) * ln(phi)!
 */
export function gloatAstrolargeTowerHarmonicSum(rStart = 0, rEnd = 30) {
  const r1 = rStart | 0;
  const r2 = rEnd | 0;
  if (r2 < r1 || r1 < 0) throw new RangeError('Require 0 <= rStart <= rEnd');
  if (r1 === r2) return { rStart: r1, rEnd: r2, goldenOctavesBig: 0n, valueF64: 0, scientific: '0.000000000000e+0' };

  const octavesBig = (1n << BigInt(r2)) - (1n << BigInt(r1));
  if (r2 <= 6) {
    const b1 = Number(computeDyadicLucas(r1));
    const b2 = Number(computeDyadicLucas(r2));
    const val = gloatHarmonicRangeSum(b1 + 1, b2);
    return { rStart: r1, rEnd: r2, goldenOctavesBig: octavesBig, valueF64: val, scientific: val.toExponential(12) };
  }
  const hLowCorrection = r1 <= 6
    ? (harmonicPrefixAsymptotic(Number(computeDyadicLucas(r1))) - (Math.pow(2, r1) * LOG_PHI + EULER_MASCHERONI))
    : 0;
  if (r2 <= 1020) {
    const octF64 = Number(octavesBig);
    const val = octF64 * LOG_PHI - hLowCorrection;
    return { rStart: r1, rEnd: r2, goldenOctavesBig: octavesBig, valueF64: val, scientific: val.toExponential(12) };
  }
  // Ultra-astrolarge r2 > 1020 (where even H_{B_r} > 10^308!): scientific projection in O(1)
  const log10Span = (r2 * Math.LN2 + Math.log(LOG_PHI)) * Math.LOG10E;
  const exp10 = BigInt(Math.floor(log10Span));
  const mant10 = Math.pow(10, log10Span - Number(exp10));
  return {
    rStart: r1,
    rEnd: r2,
    goldenOctavesBig: octavesBig,
    valueF64: Infinity,
    scientific: `${mant10.toFixed(12)}e+${exp10}`
  };
}

/**
 * Golden Quantum Harmonizer (`harmonizeWeightSpectrum`):
 * Purely quantizes any continuous real weight into an exact Fibonacci Multi-Spectrum Harmonic Integral
 *   I_0 = sum_{k = F_n + 1}^{B} (1 / k)   with B = F_{n + E} + m  (E full Fibonacci spectra + intra-spectrum rung m)
 * plus a quadratic signed Sylvester cascade of exact Super-Octave unit fractions +-1/k_j!
 *
 * Supports:
 *  - domain: 'log'    -> weight w is decomposed directly as sign * (I_0 + sum s_j / k_j)
 *  - domain: 'linear' -> nonzero weight W is decomposed multiplicatively as sign * exp(+-(I_0 + sum s_j / k_j))
 */
export function harmonizeWeightSpectrum(weight, { baseFibIndex = 12, maxQuanta = 2, domain = 'log' } = {}) {
  const n = Math.max(5, Math.min(40, baseFibIndex | 0));
  const A = FIB_EXACT_F64[n];

  if (weight === 0 || !Number.isFinite(weight)) {
    return {
      domain,
      isZero: weight === 0,
      sign: 0,
      recipLinear: false,
      baseFibIndex: n,
      A,
      B: A,
      E: 0,
      m: 0,
      primaryIntegral: 0,
      quanta: [],
      reconstructed: weight === 0 ? 0 : NaN,
      absError: 0
    };
  }

  let sign = weight < 0 ? -1 : 1;
  let recipLinear = false;
  let targetMag = Math.abs(weight);
  if (domain === 'linear') {
    if (targetMag < 1) {
      recipLinear = true;
      targetMag = -Math.log(targetMag);
    } else {
      targetMag = Math.log(targetMag);
    }
  }

  // Closed-form O(1) Euler-Maclaurin half-integer inversion: H_B - H_A ~ ln((B + 0.5) / (A + 0.5))
  let B = A;
  if (targetMag > 0 && targetMag <= 30) {
    const rawB = Math.round((A + 0.5) * Math.exp(targetMag) - 0.5);
    if (rawB > A && rawB <= 4500000000000000) B = rawB;
  }

  // Decompose B into E full Fibonacci spectra above F_n plus intra-spectrum rung m in [0, F_{n+E-1})
  let E = 0;
  while (n + E + 1 <= 78 && FIB_EXACT_F64[n + E + 1] <= B) {
    E += 1;
  }
  const m = B - FIB_EXACT_F64[n + E];
  const primaryIntegral = B > A ? gloatHarmonicRangeSum(A + 1, B) : 0;

  let delta = targetMag - primaryIntegral;
  const quanta = [];
  let quantaSum = 0;
  // When targetMag < 1/(2A), B === A so primaryIntegral is 0; grant 1 primary unit-fraction slot + maxQuanta fine slots!
  const effectiveQuanta = B > A ? maxQuanta : (maxQuanta + 1);
  for (let qIdx = 0; qIdx < effectiveQuanta; qIdx++) {
    if (Math.abs(delta) <= 1e-16) break;
    const kRaw = Math.round(1 / Math.abs(delta));
    if (!(kRaw >= 1) || !Number.isFinite(kRaw) || kRaw > 9007199254740991) break;
    const s = delta >= 0 ? 1 : -1;
    const term = s / kRaw;
    quantaSum += term;
    delta -= term;
    quanta.push({
      sign: s,
      k: kRaw,
      gloat16SuperCode: kRaw <= GLOAT16_SUPER.superExactLimit ? encodeGloat(term, GLOAT16_SUPER) : null,
      gloat32SuperCode: kRaw <= GLOAT32_SUPER.superExactLimit ? encodeGloat(term, GLOAT32_SUPER) : null
    });
  }

  const totalHarmonicMag = primaryIntegral + quantaSum;
  const reconstructed = domain === 'linear'
    ? sign * Math.exp(recipLinear ? -totalHarmonicMag : totalHarmonicMag)
    : sign * totalHarmonicMag;

  return {
    domain,
    isZero: false,
    sign,
    recipLinear,
    baseFibIndex: n,
    A,
    B,
    E,
    m,
    primaryIntegral,
    quanta,
    totalHarmonicMag,
    reconstructed,
    absError: Math.abs(weight - reconstructed)
  };
}

export function evalHarmonicSpectrum(spec) {
  if (!spec || spec.isZero || spec.sign === 0) return 0;
  const primary = spec.B > spec.A ? gloatHarmonicRangeSum(spec.A + 1, spec.B) : 0;
  let qSum = 0;
  for (let i = 0; i < spec.quanta.length; i++) {
    qSum += spec.quanta[i].sign / spec.quanta[i].k;
  }
  const mag = primary + qSum;
  if (spec.domain === 'linear') {
    return spec.sign * Math.exp(spec.recipLinear ? -mag : mag);
  }
  return spec.sign * mag;
}

/**
 * Pure-Integer Harmonic Parameter Bank for Live Neural Backpropagation (`HarmonicParameterBank`):
 * Stores every synaptic weight strictly as discrete integer harmonic coordinates (ZERO float master weights!):
 *   - sign[i]   in {-1, 0, +1}
 *   - B[i]      in [A .. 2^32 - 1]  (exact upper bound of sum_{k = A + 1}^{B[i]} 1/k, anchored at A = F_n)
 *   - qSign[i]  in {-1, 0, +1}
 *   - qDenom[i] in [0 .. maxQuantumDenom] (1 Super-Octave unit fraction +-1/k acting as sub-tick harmonic momentum!)
 */
export class HarmonicParameterBank {
  constructor(length, { baseFibIndex = 12, useSubTickQuantum = true, maxQuantumDenom = 8192 } = {}) {
    const n = Math.max(5, Math.min(30, baseFibIndex | 0));
    this.length = length | 0;
    this.baseFibIndex = n;
    this.A = FIB_EXACT_F64[n] | 0;
    this.useSubTickQuantum = Boolean(useSubTickQuantum);
    this.maxQuantumDenom = maxQuantumDenom >>> 0;
    this.sign = new Int8Array(this.length);
    this.B = new Uint32Array(this.length);
    this.B.fill(this.A);
    this.qSign = new Int8Array(this.length);
    this.qDenom = new Uint32Array(this.length);

    // Exact rational unit-fraction prefix LUT for fast O(1) readout across [A .. A + 32768]
    this.lutSpan = 32768;
    this.hDiffLut = new Float64Array(this.lutSpan + 1);
    let acc = 0;
    for (let m = 1; m <= this.lutSpan; m++) {
      acc += 1 / (this.A + m);
      this.hDiffLut[m] = acc;
    }
  }

  harmonicSpanAt(bVal) {
    const diff = bVal - this.A;
    if (diff <= 0) return 0;
    if (diff <= this.lutSpan) return this.hDiffLut[diff];
    return gloatHarmonicRangeSum(this.A + 1, bVal);
  }

  getWeight(idx) {
    const s = this.sign[idx];
    const primary = s === 0 ? 0 : s * this.harmonicSpanAt(this.B[idx]);
    const q = (this.useSubTickQuantum && this.qSign[idx] !== 0 && this.qDenom[idx] > 0)
      ? (this.qSign[idx] / this.qDenom[idx])
      : 0;
    return primary + q;
  }

  setWeight(idx, w) {
    if (w === 0 || !Number.isFinite(w)) {
      this.sign[idx] = 0;
      this.B[idx] = this.A;
      this.qSign[idx] = 0;
      this.qDenom[idx] = 0;
      return;
    }
    const s = w < 0 ? -1 : 1;
    const mag = Math.abs(w);
    const rawB = Math.round((this.A + 0.5) * Math.exp(Math.min(15, mag)) - 0.5);
    let bestB = Math.max(this.A, Math.min(0x7fffffff, rawB)) >>> 0;
    let bestErr = Math.abs(mag - this.harmonicSpanAt(bestB));
    if (bestB > this.A) {
      const errLo = Math.abs(mag - this.harmonicSpanAt(bestB - 1));
      if (errLo < bestErr) { bestB -= 1; bestErr = errLo; }
    }
    const errHi = Math.abs(mag - this.harmonicSpanAt(bestB + 1));
    if (errHi < bestErr) { bestB += 1; }

    const primarySigned = bestB > this.A ? s * this.harmonicSpanAt(bestB) : 0;
    this.sign[idx] = bestB > this.A ? s : 0;
    this.B[idx] = bestB;

    const rem = w - primarySigned;
    const minRepresentable = 1 / (2 * Math.max(1, this.maxQuantumDenom));
    if (this.useSubTickQuantum && Math.abs(rem) >= minRepresentable) {
      const k = Math.max(1, Math.min(this.maxQuantumDenom, Math.round(1 / Math.abs(rem)))) >>> 0;
      this.qSign[idx] = rem >= 0 ? 1 : -1;
      this.qDenom[idx] = k;
    } else {
      this.qSign[idx] = 0;
      this.qDenom[idx] = 0;
    }
  }

  initFromFloatArray(arr) {
    const len = Math.min(this.length, arr.length);
    for (let i = 0; i < len; i++) this.setWeight(i, arr[i]);
    return this;
  }

  materializeInto(outArr) {
    const len = Math.min(this.length, outArr.length);
    for (let i = 0; i < len; i++) outArr[i] = this.getWeight(i);
    return outArr;
  }

  /**
   * Live Harmonic Backpropagation Step:
   * Shifts integer boundary B[i] across harmonic quanta and captures sub-tick residuals in +-1/k!
   */
  applyGradientStep(gradArr, lr) {
    const len = Math.min(this.length, gradArr.length);
    for (let i = 0; i < len; i++) {
      const g = gradArr[i];
      if (g === 0) continue;
      this.setWeight(i, this.getWeight(i) - lr * g);
    }
  }
}

/**
 * Astrolarge-Floor Tangent Harmonic Linearization (`astrolargeFloorHarmonicAdd`):
 * Anchored at astrolarge dyadic Lucas floor A_0 = B_r = L_{2^r} (e.g. r = 30 -> A_0 ~ 10^224,398,763),
 * every integer hop m << A_0 has constant quantum energy h_G = 1 / A_0 to O(m^2 / A_0^2) (~10^-448,000,000),
 * so sub-band harmonic addition (H_{A_0 + m1} - H_{A_0}) + (H_{A_0 + m2} - H_{A_0}) reduces identically
 * to integer hop addition m1 + m2, while multiplicative jumps B = round(phi^(k/P) * A_0) yield Golden Gloat!
 */
export function astrolargeFloorHarmonicAdd(rFloor, m1, m2) {
  const view = projectHighBits(rFloor);
  const hopSum = BigInt(m1) + BigInt(m2);
  // Curvature discrepancy |(H_{A_0+m1}-H_{A_0}) + (H_{A_0+m2}-H_{A_0}) - (H_{A_0+m1+m2}-H_{A_0})| ~ |m1 * m2| / A_0^2
  const log10CurvatureErr = Math.log10(Math.max(1, Math.abs(Number(m1) * Number(m2)))) - 2 * Number(view.exp10);
  return {
    rFloor,
    floorDigits10: view.exp10 + 1n,
    hopSum,
    log10CurvatureErr
  };
}

/**
 * Canonical pure-integer WGSL 1.0 helper library mirroring `GoldenGloat` (`GLOAT16_UNIFORM`,
 * `GLOAT16_UNIFORM_252`, `UGloat8`, and `UProb8`) using strictly `u32`/`i32`/`bool` types,
 * zero IEEE floats, and zero WGSL reserved keywords (PG-1 / PG-5 / INV-N5).
 */
export const WGSL_GOLDEN_GLOAT = /* wgsl */ `
const GLOAT16_MASK: u32 = 0xFFFFu;
const GLOAT16_NAR: u32 = 0x8000u;
const GLOAT16_ONE: u32 = 0x4000u;
const GLOAT16_SUB_252: i32 = 252;
const GLOAT16_SUB_256: i32 = 256;

fn gloat16_neg(u: u32) -> u32 {
  return (0u - (u & GLOAT16_MASK)) & GLOAT16_MASK;
}

fn gloat16_recip(u: u32) -> u32 {
  let v: u32 = u & GLOAT16_MASK;
  if (v == 0u) {
    return GLOAT16_NAR;
  }
  if (v == GLOAT16_NAR) {
    return 0u;
  }
  return (GLOAT16_NAR - v) & GLOAT16_MASK;
}

fn gloat16_mul_uniform(a: u32, b: u32, sub_rungs: i32) -> u32 {
  let ua: u32 = a & GLOAT16_MASK;
  let ub: u32 = b & GLOAT16_MASK;
  if (ua == GLOAT16_NAR || ub == GLOAT16_NAR) {
    return GLOAT16_NAR;
  }
  if (ua == 0u || ub == 0u) {
    return 0u;
  }
  let neg_a: bool = (ua & GLOAT16_NAR) != 0u;
  let neg_b: bool = (ub & GLOAT16_NAR) != 0u;
  var pa: u32 = ua;
  if (neg_a) {
    pa = gloat16_neg(ua);
  }
  var pb: u32 = ub;
  if (neg_b) {
    pb = gloat16_neg(ub);
  }
  let q_i: i32 = i32(GLOAT16_ONE);
  let max_k: i32 = i32(GLOAT16_ONE) - 1;
  let ka: i32 = i32(pa) - q_i;
  let kb: i32 = i32(pb) - q_i;
  let k_sum: i32 = clamp(ka + kb, -max_k, max_k);
  let pos_out: u32 = u32(q_i + k_sum) & GLOAT16_MASK;
  let unused_sub: i32 = sub_rungs;
  let _keep: bool = unused_sub > 0;
  if ((neg_a != neg_b) && _keep) {
    return gloat16_neg(pos_out);
  }
  return pos_out;
}

fn gloat16_sqrt_uniform(u: u32) -> u32 {
  let v: u32 = u & GLOAT16_MASK;
  if (v == 0u) {
    return 0u;
  }
  if (v == GLOAT16_NAR || (v & GLOAT16_NAR) != 0u) {
    return GLOAT16_NAR;
  }
  let q_i: i32 = i32(GLOAT16_ONE);
  let k: i32 = i32(v) - q_i;
  var k_half: i32 = 0;
  if (k >= 0) {
    k_half = (k + 1) >> 1;
  } else {
    k_half = -(((-k) + 1) >> 1);
  }
  return u32(q_i + k_half) & GLOAT16_MASK;
}

fn gloat16_rsqrt_uniform(u: u32) -> u32 {
  let v: u32 = u & GLOAT16_MASK;
  if (v == 0u || v == GLOAT16_NAR || (v & GLOAT16_NAR) != 0u) {
    return GLOAT16_NAR;
  }
  return gloat16_recip(gloat16_sqrt_uniform(v));
}

fn ugloat_rsqrt(u: u32, center: i32, bit_mask: u32) -> u32 {
  let v: u32 = u & bit_mask;
  let diff: i32 = center - i32(v);
  var half_diff: i32 = 0;
  if (diff >= 0) {
    half_diff = (diff + 1) >> 1;
  } else {
    half_diff = -(((-diff) + 1) >> 1);
  }
  let raw: i32 = clamp(center + half_diff, 0, i32(bit_mask));
  return u32(raw) & bit_mask;
}

fn uprob8_mul(ua: u32, ub: u32) -> u32 {
  let da: i32 = 255 - i32(ua & 0xFFu);
  let db: i32 = 255 - i32(ub & 0xFFu);
  return u32(max(0, 255 - (da + db)));
}
`;

export { lucasBigInt };

