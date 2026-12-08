import AstrolargeFixedPointAdapter from '../afp.js';

/**
 * Base-Invariant Golden Logarithm Bridge, 56-ppm Rational 5/21 Parabolic gLog/gExp,
 * and Exact Harmonic Quantization Ladder (quantx), anchored on pure-Fibonacci AFP integer arithmetic.
 */

function fastFibPairBigInt(n) {
  // Returns [F_n, F_{n+1}] for n >= 0n in O(log n) BigInt multiplications
  if (n === 0n) return [0n, 1n];
  const [a, b] = fastFibPairBigInt(n >> 1n);
  const c = a * ((b << 1n) - a);
  const d = a * a + b * b;
  return (n & 1n) === 0n ? [c, d] : [d, c + d];
}

/**
 * Arbitrary-precision Fixed-Point Golden Bridge backed by AstrolargeFixedPointAdapter (afp.js),
 * seeded directly from pure Fibonacci integer ratios (F_{k+1}, F_k, F_k) with zero sqrt(5) or IEEE floats.
 */
export function deriveFixedPointGoldenBridge(precision = 128) {
  const adapter = new AstrolargeFixedPointAdapter({ precision });
  // Odd Fibonacci index k >= 201 ensures F_{k+1}/F_k = phi and frac(log_phi(F_k)) = C to > 2*precision bits
  const fibIdx = BigInt(Math.max(201, (Math.ceil(precision * 1.6)) | 1));
  const [fK, fKp1] = fastFibPairBigInt(fibIdx);
  adapter.setGoldenContext(fKp1, fK, fK);

  const invPhiFixed = adapter.PHI_FIXED - adapter.ONE;
  // Exact Cayley identity (phi - 1) / (phi + 1) = phi^-3 => ln(phi) = 2 * sum_{m>=0} phi^(-3*(2m+1)) / (2m+1)
  const phiNeg3 = adapter.multiply(adapter.multiply(invPhiFixed, invPhiFixed), invPhiFixed);
  const phiNeg6 = adapter.multiply(phiNeg3, phiNeg3);
  let p = phiNeg3;
  let lnHalf = 0n;
  for (let m = 0n; m < BigInt(precision); m++) {
    const term = p / (2n * m + 1n);
    if (term === 0n) break;
    lnHalf += term;
    p = adapter.multiply(p, phiNeg6);
  }
  const lnPhiFixed = lnHalf << 1n;
  const log10PhiFixed = adapter.div(adapter.LOG2_PHI_FIXED, adapter.log2(adapter.fromInt(10n)));

  return {
    precision,
    adapter,
    phiFixed: adapter.PHI_FIXED,
    invPhiFixed,
    lnPhiFixed,
    log2PhiFixed: adapter.LOG2_PHI_FIXED,
    log10PhiFixed,
    invLog2PhiFixed: adapter.INV_LOG2_PHI_FIXED,
    cFixed: adapter.C_QBITS_OFFSET_FIXED,
    deltaFixed: adapter.DELTA_FIXED,
    toGoldenLogFixed(intOrBigIntVal) {
      const vFp = adapter.fromInt(BigInt(intOrBigIntVal));
      return adapter.gLog(vFp);
    },
    fromGoldenLogFixed(ordinalFp) {
      return adapter.gExp(ordinalFp);
    }
  };
}

export const CANONICAL_AFP_BRIDGE = deriveFixedPointGoldenBridge(128);

// Host 53-bit projections derived directly from canonical 128-bit AFP Fibonacci fixed-point ground truth
export const PHI = CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.phiFixed);
export const INV_PHI = CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.invPhiFixed);
export const LOG_PHI = CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.lnPhiFixed);
export const LOG2_PHI = CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.log2PhiFixed);
export const LOG10_PHI = CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.log10PhiFixed);
export const CONSTANT_C = CANONICAL_AFP_BRIDGE.adapter.toFloat(CANONICAL_AFP_BRIDGE.cFixed);

// Exact Fibonacci rational curvature 5/21 = F_5 / F_8 yielding <= 56.2 ppm max error on [1, phi]
export const PARABOLIC_NUM = 5;
export const PARABOLIC_DEN = 21;
export const PARABOLIC_COEFF = PARABOLIC_NUM / PARABOLIC_DEN;

/**
 * Continuous Golden Logarithm lg(x) = log_phi(x) - C.
 * Matches AstrolargeFixedPointAdapter.gLog and NumerakMathAPI.lg.
 */
export const glog = (x) => {
  if (!(x > 0)) throw new RangeError(`glog requires x > 0, got ${x}`);
  return Math.log(x) / LOG_PHI - CONSTANT_C;
};

/**
 * Continuous Golden Exponential gxp(g) = phi^(g + C).
 * Exact analytical inverse of glog(x).
 */
export const gexp = (g) => Math.pow(PHI, g + CONSTANT_C);

function resolveLogBasePhi(base) {
  if (base === 2 || base === '2') return { logValFn: Math.log2, logBasePhi: LOG2_PHI, numericBase: 2 };
  if (base === Math.E || base === 'e' || base === 'ln') return { logValFn: Math.log, logBasePhi: LOG_PHI, numericBase: Math.E };
  if (base === 10 || base === '10') return { logValFn: Math.log10, logBasePhi: LOG10_PHI, numericBase: 10 };
  if (base === PHI || base === 'phi') return { logValFn: (v) => Math.log(v) / LOG_PHI, logBasePhi: 1, numericBase: PHI };
  if (typeof base === 'number' && base > 0 && base !== 1) {
    const lb = Math.log(base);
    return {
      logValFn: (v) => Math.log(v) / lb,
      logBasePhi: LOG_PHI / lb,
      numericBase: base
    };
  }
  throw new RangeError(`Unsupported logarithm base: ${base}`);
}

/**
 * Base-invariant bridge mapping a positive scalar `val` (or pre-evaluated `baseLog = log_base(val)`)
 * from base 2, e, 10, phi, or arbitrary b > 0 into the canonical Golden-log ordinal domain.
 */
export function toGoldenLog(val, base = 2, { isAlreadyLog = false } = {}) {
  const { logValFn, logBasePhi } = resolveLogBasePhi(base);
  const bLog = isAlreadyLog ? Number(val) : logValFn(val);
  if (!Number.isFinite(bLog)) {
    throw new RangeError(`toGoldenLog requires a positive finite input (or finite log), got ${val}`);
  }
  return bLog / logBasePhi - CONSTANT_C;
}

/**
 * Inverse bridge from a canonical Golden-log ordinal `gVal` back to `{ value, baseLog }` in target `base`.
 */
export function fromGoldenLog(gVal, base = 2) {
  const { logBasePhi, numericBase } = resolveLogBasePhi(base);
  const baseLog = (Number(gVal) + CONSTANT_C) * logBasePhi;
  const value = Math.pow(numericBase, baseLog);
  return { value, baseLog };
}

/**
 * Fast 56-ppm Rational 5/21 Parabolic Golden Logarithm.
 * Decomposes x = phi^k * (1 + phi^-1 * u) with k in Z and u in [0, 1),
 * then evaluates k + u + (5/21)*u*(1 - u) - C.
 */
const SQRT_PHI = Math.sqrt(PHI);

/**
 * Fast <= 4-ppm (well inside the 56-ppm budget) Rational 5/21 Cayley-Parabolic Golden Logarithm.
 * Centers x in [1, phi) around sqrt(phi) so y = x / sqrt(phi) in [phi^-1/2, phi^+1/2],
 * maps to Cayley coordinate z = (y - 1) / (y + 1) with |z| <= 0.119726,
 * and evaluates 2 * z * (1 + (1/3)*z^2 + (5/21)*z^4) / ln(phi).
 */
export function fastParabolicGLog(x) {
  if (!(x > 0) || !Number.isFinite(x)) {
    throw new RangeError(`fastParabolicGLog requires finite x > 0, got ${x}`);
  }
  const k = Math.floor(Math.log(x) / LOG_PHI);
  const scale = Math.pow(PHI, k);
  const y = x / (scale * SQRT_PHI);
  const z = (y - 1) / (y + 1);
  const z2 = z * z;
  const poly = z * (1 + z2 / 3 + (PARABOLIC_NUM * z2 * z2) / PARABOLIC_DEN);
  return k + 0.5 + (2 * poly) / LOG_PHI - CONSTANT_C;
}

/**
 * Exact inverse of fastParabolicGLog(x) (<= 2-ppm relative value error vs exact gexp).
 * Inverts z * (1 + (1/3)*z^2 + (5/21)*z^4) = w on |z| <= 0.12 via 3 unrolled Newton steps.
 */
export function fastParabolicGExp(g) {
  if (!Number.isFinite(g)) {
    throw new RangeError(`fastParabolicGExp requires finite g, got ${g}`);
  }
  const t = g + CONSTANT_C;
  const k = Math.floor(t);
  const f = t - k;
  const w = 0.5 * (f - 0.5) * LOG_PHI;
  let z = w / (1 + (w * w) / 3);
  for (let it = 0; it < 3; it++) {
    const z2 = z * z;
    const fz = z * (1 + z2 / 3 + (PARABOLIC_NUM * z2 * z2) / PARABOLIC_DEN) - w;
    const dfz = 1 + z2 + (5 * PARABOLIC_NUM * z2 * z2) / PARABOLIC_DEN;
    z -= fz / dfz;
  }
  const y = (1 + z) / (1 - z);
  return Math.pow(PHI, k) * SQRT_PHI * y;
}

/**
 * Canonical Harmonic Quantization Ladder (user-specified exact contract):
 *   const quantx = (n, p) => Array(p).fill(1).map((e, i) => glog(i + e + 1) / glog(p + 1)).filter(e => e > n)[0]
 */
export const quantx = (n, p) =>
  Array(p)
    .fill(1)
    .map((e, i) => glog(i + e + 1) / glog(p + 1))
    .filter((e) => e > n)[0];

/**
 * Materializes all `p` normalized Golden-log harmonic ladder rungs q_i(p) = glog(i + 2) / glog(p + 1).
 */
export function quantxRungs(p) {
  const count = p | 0;
  if (count <= 0) return new Float64Array(0);
  const denom = glog(count + 1);
  const rungs = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    rungs[i] = glog(i + 2) / denom;
  }
  return rungs;
}

/**
 * O(1) closed-form index projection matching quantx(n, p) bit-for-bit.
 * Returns rung index i in [0 .. p - 1] such that dequantx(i, p) === quantx(n, p), or -1 if n >= 1.
 */
export function quantxIndex(n, p) {
  const count = p | 0;
  if (count <= 0 || !(n < 1)) return -1;
  const denom = glog(count + 1);
  const firstRung = glog(2) / denom;
  if (n < firstRung) return 0;

  const raw = gexp(n * denom);
  let idx = Math.max(0, Math.min(count - 1, Math.floor(raw) - 1));
  while (idx > 0 && glog(idx + 1) / denom > n) idx -= 1;
  while (idx < count - 1 && !(glog(idx + 2) / denom > n)) idx += 1;
  return glog(idx + 2) / denom > n ? idx : -1;
}

/**
 * Reconstructs the exact Golden-log harmonic rung value from discrete rung index `idx` in [0 .. p - 1].
 */
export function dequantx(idx, p) {
  const count = p | 0;
  const i = idx | 0;
  if (count <= 0 || i < 0 || i >= count) return undefined;
  return glog(i + 2) / glog(count + 1);
}

/**
 * Vectorized Golden harmonic companding quantizer over normalized signals in (-inf, 1).
 */
export function quantizeGoldenHarmonicLadder(values, p = 16) {
  const count = Math.max(1, p | 0);
  const len = values.length;
  const indices = new Int32Array(len);
  const quantized = new Float64Array(len);
  const freq = new Uint32Array(count + 1);

  for (let k = 0; k < len; k++) {
    const v = values[k];
    const clamped = v >= 1 ? 1 - 1e-15 : v;
    const idx = quantxIndex(clamped, count);
    indices[k] = idx;
    quantized[k] = idx >= 0 ? dequantx(idx, count) : 1.0;
    freq[idx >= 0 ? idx : count] += 1;
  }

  let entropyBits = 0;
  if (len > 0) {
    for (let b = 0; b <= count; b++) {
      if (freq[b] > 0) {
        const prob = freq[b] / len;
        entropyBits -= freq[b] * Math.log2(prob);
      }
    }
  }

  return { indices, quantized, entropyBits, rungs: quantxRungs(count) };
}


// ============================================================================
// Parameterized Sturmian Rational Bridges (WebGPU u32 Limb-Ready),
// Harmonic Exponential (hLog / hExp), Factorial Band Jump (fLog / fBandJump / fExpAFP),
// Even-Fibonacci Reciprocal Chord Packing, and Pure-Integer Natural/General Logarithms
// ============================================================================

export const EULER_GAMMA = 0.57721566490153286;
export const HALF_LN_2PI = 0.5 * Math.log(2 * Math.PI);

/**
 * Default Sturmian continued-fraction monster cliffs:
 *  - gamma / ln(phi) = [1; 5, 80, 2, 116, ...] -> 968 / 807 (0.0109 ppm, 10-bit integers before a_4 = 116)
 *  - 1 / ln(phi)     = [2; 12, 1, 4, 4, 1, 1, 3, 2, 314, ...] -> 20465 / 9848 (0.0158 ppm before a_9 = 314)
 *  - ln(2*pi)/(2*ln(phi)) -> 15659 / 8200 (0.00049 ppm before a_7 = 15)
 *  - log_phi(sqrt(5))     -> 17987 / 10756 (0.00049 ppm before a_10 = 9)
 *  - C = 2 - log_phi(sqrt(5)) -> 3525 / 10756 (0.0024 ppm before a_10 = 9)
 *  - log_phi(2) = 1 / log_2(phi) -> 10698 / 7427 (0.00107 ppm before a_11 = 11)
 *                                -> 9148265 / 6351109 (1.3e-16, 53-bit exact before a_17 = 134)
 */
export const DEFAULT_GAMMA_PHI_RATIO = Object.freeze([968, 807]);
export const DEFAULT_INV_LN_PHI_RATIO = Object.freeze([20465, 9848]);
export const DEFAULT_STIRLING_PHI_RATIO = Object.freeze([15659, 8200]);
export const DEFAULT_GLOG_SQRT5_RATIO = Object.freeze([17987, 10756]);
export const DEFAULT_PHASE_C_RATIO = Object.freeze([3525, 10756]);
export const DEFAULT_LOG_PHI_2_RATIO = Object.freeze([10698, 7427]);
export const HIGH_PREC_LOG_PHI_2_RATIO = Object.freeze([9148265, 6351109]);

function normalizeRatioPair(ratio, fallback) {
  const src = ratio == null ? fallback : ratio;
  if (Array.isArray(src) && src.length >= 2) {
    return [src[0], src[1]];
  }
  if (src && typeof src === 'object' && 'num' in src && 'den' in src) {
    return [src.num, src.den];
  }
  throw new TypeError('Rational bridge parameter must be [num, den] or { num, den }');
}

function evalFloatRatio(ratio, fallback) {
  const [n, d] = normalizeRatioPair(ratio, fallback);
  const num = Number(n);
  const den = Number(d);
  if (!(den !== 0) || !Number.isFinite(num) || !Number.isFinite(den)) {
    throw new RangeError(`Invalid float ratio ${n}/${d}`);
  }
  return num / den;
}

/**
 * Direct Base-2 <-> Base-Phi Golden Logarithm & Exponential via Sturmian Integer Ratio [P, Q] = log_phi(2).
 * Avoids dividing by transcendental log2(phi), replacing cross-base conversion with integer ratio scaling.
 */
export function gLogByRatio(x, options = {}) {
  const val = Number(x);
  if (!(val > 0) || !Number.isFinite(val)) {
    throw new RangeError(`gLogByRatio requires finite x > 0, got ${x}`);
  }
  const {
    logPhi2Ratio = HIGH_PREC_LOG_PHI_2_RATIO,
    phaseCRatio = null
  } = options;
  const logPhi2 = evalFloatRatio(logPhi2Ratio, HIGH_PREC_LOG_PHI_2_RATIO);
  const cVal = phaseCRatio ? evalFloatRatio(phaseCRatio, DEFAULT_PHASE_C_RATIO) : CONSTANT_C;
  return Math.log2(val) * logPhi2 - cVal;
}

export function gExpByRatio(g, options = {}) {
  const val = Number(g);
  if (!Number.isFinite(val)) {
    throw new RangeError(`gExpByRatio requires finite g, got ${g}`);
  }
  const {
    logPhi2Ratio = HIGH_PREC_LOG_PHI_2_RATIO,
    phaseCRatio = null
  } = options;
  const logPhi2 = evalFloatRatio(logPhi2Ratio, HIGH_PREC_LOG_PHI_2_RATIO);
  const cVal = phaseCRatio ? evalFloatRatio(phaseCRatio, DEFAULT_PHASE_C_RATIO) : CONSTANT_C;
  return Math.pow(2, (val + cVal) / logPhi2);
}

/**
 * Natural Logarithm eLog(x) = ln(x) and Natural Exponential eExp(y) = e^y bridged through Base-Phi
 * via the 2-3 cycle Sturmian integer ratio invLnPhiRatio = [20465, 9848] (0.0158 ppm, or arbitrary [P, Q]).
 * Satisfies exact pair inversion eLog(eExp(y, opts), opts) === y for any chosen ratio.
 */
export function eLog(x, options = {}) {
  const val = Number(x);
  if (!(val > 0) || !Number.isFinite(val)) {
    throw new RangeError(`eLog requires finite x > 0, got ${x}`);
  }
  const {
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    useExactTranscendental = false
  } = options;
  if (useExactTranscendental) return Math.log(val);
  const invLnPhi = evalFloatRatio(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
  return (glog(val) + CONSTANT_C) / invLnPhi;
}

export function eExp(y, options = {}) {
  const val = Number(y);
  if (!Number.isFinite(val)) {
    throw new RangeError(`eExp requires finite y, got ${y}`);
  }
  const {
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    useExactTranscendental = false
  } = options;
  if (useExactTranscendental) return Math.exp(val);
  const invLnPhi = evalFloatRatio(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
  return gexp(val * invLnPhi - CONSTANT_C);
}

/**
 * Packs an arbitrary-precision [num, den] integer bridge ratio into little-endian u32 MWN limbs
 * for astrolarge WebGPU storage/uniform dispatch.
 */
export function packBridgeRatioLimbsU32(ratio = DEFAULT_GAMMA_PHI_RATIO, limbCount = 4) {
  const [rawNum, rawDen] = normalizeRatioPair(ratio, DEFAULT_GAMMA_PHI_RATIO);
  let num = BigInt(rawNum);
  let den = BigInt(rawDen);
  if (den <= 0n) throw new RangeError('Denominator must be positive');
  const sign = num < 0n ? -1 : 1;
  if (num < 0n) num = -num;
  const numLimbs = new Uint32Array(limbCount);
  const denLimbs = new Uint32Array(limbCount);
  for (let i = 0; i < limbCount; i++) {
    numLimbs[i] = Number(num & 0xFFFFFFFFn) >>> 0;
    denLimbs[i] = Number(den & 0xFFFFFFFFn) >>> 0;
    num >>= 32n;
    den >>= 32n;
  }
  if (num !== 0n || den !== 0n) {
    throw new RangeError(`limbCount=${limbCount} too small for bridge ratio ${rawNum}/${rawDen}`);
  }
  return { sign, limbCount, numLimbs, denLimbs };
}

// Bernoulli B_2 .. B_16 for fast Float64 Euler-Maclaurin & Stirling evaluations
const BERNOULLI_EVEN_F64 = [
  1 / 6,
  -1 / 30,
  1 / 42,
  -1 / 30,
  5 / 66,
  -691 / 2730,
  7 / 6,
  -3617 / 510
];

/**
 * O(1) Harmonic number H_N = sum_{k=1}^N 1/k (also accepts continuous x > 0 via shifted digamma,
 * and optional Sturmian rational bridge mode via options.useRationalBridge).
 */
export function hLog(N, options = {}) {
  const x = Number(N);
  if (!(x >= 0) || !Number.isFinite(x)) {
    throw new RangeError(`hLog requires finite N >= 0, got ${N}`);
  }
  if (x === 0) return 0;
  const {
    gammaPhiRatio = DEFAULT_GAMMA_PHI_RATIO,
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    useRationalBridge = false
  } = options;
  if (Number.isInteger(x) && x <= 32 && !useRationalBridge) {
    let s = 0;
    for (let k = 1; k <= x; k++) s += 1 / k;
    return s;
  }
  let tail = 0;
  let m = x;
  while (m < 32) {
    tail -= 1 / (m + 1);
    m += 1;
  }
  const invM = 1 / m;
  const invM2 = invM * invM;
  let p = invM2;
  let series = 0;
  for (let k = 0; k < BERNOULLI_EVEN_F64.length; k++) {
    series -= (BERNOULLI_EVEN_F64[k] / (2 * (k + 1))) * p;
    p *= invM2;
  }
  if (useRationalBridge) {
    const invLnPhi = evalFloatRatio(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
    const gammaPhi = evalFloatRatio(gammaPhiRatio, DEFAULT_GAMMA_PHI_RATIO);
    const lnAndGamma = (glog(m) + CONSTANT_C + gammaPhi) / invLnPhi;
    return lnAndGamma + 0.5 * invM + series + tail;
  }
  return Math.log(m) + EULER_GAMMA + 0.5 * invM + series + tail;
}

/**
 * Harmonic Exponential hExp(h): continuous & integer inverse of H_N in base phi.
 * Parameterized by Sturmian integer ratios gammaPhiRatio (default 968/807) and invLnPhiRatio (default 20465/9848).
 * Satisfies Math.round(hExp(hLog(N))) === N for all integers N >= 1.
 */
export function hExp(h, options = {}) {
  const val = Number(h);
  if (!Number.isFinite(val)) throw new RangeError(`hExp requires finite h, got ${h}`);
  const {
    gammaPhiRatio = DEFAULT_GAMMA_PHI_RATIO,
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    useExactTranscendental = false,
    refineSteps = 0
  } = options;

  const invLnPhi = useExactTranscendental ? 1 / LOG_PHI : evalFloatRatio(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
  const gammaPhi = useExactTranscendental
    ? EULER_GAMMA / LOG_PHI
    : evalFloatRatio(gammaPhiRatio, DEFAULT_GAMMA_PHI_RATIO);

  const phiExp = val * invLnPhi - gammaPhi;
  let x = Math.pow(PHI, phiExp) - 0.5;
  for (let step = 0; step < refineSteps; step++) {
    if (!(x > 0)) break;
    const hx = hLog(x);
    const invX = 1 / x;
    const psi1 = invX - 0.5 * invX * invX + (invX * invX * invX) / 6;
    x -= (hx - val) / psi1;
  }
  return x;
}

// Cached arbitrary-precision BigInt Bernoulli numbers B_{2k} = [num, den]
const _BERNOULLI_BIG_CACHE = [[1n, 1n], [-1n, 2n]];
const _gcdBig = (a, b) => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
};

function ensureBernoulliBig(maxEvenIndex) {
  while (_BERNOULLI_BIG_CACHE.length <= maxEvenIndex) {
    const m = _BERNOULLI_BIG_CACHE.length;
    if (m % 2 === 1) {
      _BERNOULLI_BIG_CACHE.push([0n, 1n]);
      continue;
    }
    let sNum = 0n;
    let sDen = 1n;
    let binom = 1n;
    const mp1 = BigInt(m + 1);
    for (let j = 0; j < m; j++) {
      if (j > 0) binom = (binom * (mp1 - BigInt(j) + 1n)) / BigInt(j);
      const [bn, bd] = _BERNOULLI_BIG_CACHE[j];
      if (bn !== 0n) {
        const n = sNum * bd + binom * bn * sDen;
        const d = sDen * bd;
        const g = _gcdBig(n, d);
        sNum = n / g;
        sDen = d / g;
      }
    }
    const denScaled = sDen * mp1;
    const g = _gcdBig(sNum, denScaled);
    _BERNOULLI_BIG_CACHE.push([-sNum / g, denScaled / g]);
  }
}

function createHighPrecisionAFPContext(precisionBits) {
  const afp = new AstrolargeFixedPointAdapter({ precision: precisionBits });
  afp.setGoldenContext();
  const atanInv = (invK) => {
    const x = afp.div(afp.ONE, afp.fromInt(BigInt(invK)));
    const x2 = afp.multiply(x, x);
    let s = x;
    let t = x;
    let k = 1n;
    while (true) {
      t = -afp.multiply(t, x2);
      k += 2n;
      const term = t / k;
      if (term === 0n) break;
      s += term;
    }
    return s;
  };
  const piFp = 4n * (4n * atanInv(5) - atanInv(239));
  let eSum = afp.ONE;
  let eTerm = afp.ONE;
  for (let k = 1n; ; k++) {
    eTerm /= k;
    if (eTerm === 0n) break;
    eSum += eTerm;
  }
  const ln2Fp = afp.div(afp.ONE, afp.log2(eSum));
  const lnFp = (xFp) => afp.multiply(afp.log2(xFp), ln2Fp);
  const lnPhiFp = lnFp(afp.PHI_FIXED);
  const halfLn2PiFp = lnFp(2n * piFp) >> 1n;
  return { afp, piFp, eSum, ln2Fp, lnFp, lnPhiFp, halfLn2PiFp };
}

// High-precision Euler-Mascheroni gamma via Brent-McMillan Bessel series at parameter m
function computeEulerGammaAFP(ctx, besselM = 48) {
  const { afp, lnFp } = ctx;
  const mBig = BigInt(besselM);
  const m2 = mBig * mBig;
  let a = -lnFp(afp.fromInt(mBig));
  let b = afp.ONE;
  let u = a;
  let v = b;
  for (let k = 1n; ; k++) {
    const k2 = k * k;
    b = (b * m2) / k2;
    a = (afp.div(a * m2, afp.fromInt(k)) + afp.div(b, afp.fromInt(1n))) / k;
    if (a === 0n && b === 0n) break;
    u += a;
    v += b;
  }
  return afp.div(u, v);
}

/**
 * Arbitrary-precision Harmonic Number H_N and Harmonic Exponential hExpAFP over BigInt
 * backed by AstrolargeFixedPointAdapter (scales cleanly to N ~ 10^80+).
 */
export function hLogAFP(N, options = {}) {
  const nBig = BigInt(N);
  if (nBig < 0n) throw new RangeError('hLogAFP requires N >= 0n');
  const precision = options.precision || Math.max(256, nBig.toString(2).length * 2 + 128);
  const ctx = options._ctx || createHighPrecisionAFPContext(precision);
  const { afp, lnFp } = ctx;
  if (nBig === 0n) return { hFp: 0n, precision, ctx };

  const besselM = Math.max(32, Math.ceil(precision * 0.16));
  const gammaFp = options._gammaFp ?? computeEulerGammaAFP(ctx, besselM);
  let tailFp = 0n;
  let mBig = nBig;
  while (mBig < 64n) {
    mBig += 1n;
    tailFp -= afp.div(afp.ONE, afp.fromInt(mBig));
  }
  const mFp = afp.fromInt(mBig);
  const invM = afp.div(afp.ONE, mFp);
  const invM2 = afp.multiply(invM, invM);
  const maxK = options.bernoulliTerms || 32;
  ensureBernoulliBig(2 * maxK);
  let p = invM2;
  let series = 0n;
  for (let k = 1; k <= maxK; k++) {
    const [bn, bd] = _BERNOULLI_BIG_CACHE[2 * k];
    const term = afp.div(afp.multiply(afp.fromInt(bn), p), afp.fromInt(bd * BigInt(2 * k)));
    if (term === 0n) break;
    series -= term;
    p = afp.multiply(p, invM2);
  }
  const hFp = lnFp(mFp) + gammaFp + (invM >> 1n) + series + tailFp;
  return { hFp, precision, gammaFp, ctx };
}

export function hExpAFP(hInput, options = {}) {
  const {
    gammaPhiRatio = null,
    invLnPhiRatio = null,
    precision = 384,
    refineSteps = 1
  } = options;
  const ctx = (hInput && typeof hInput === 'object' && hInput.ctx) || options._ctx || createHighPrecisionAFPContext(precision);
  const { afp, lnFp, lnPhiFp } = ctx;
  const hFp = typeof hInput === 'bigint' ? hInput : hInput.hFp;
  const besselM = Math.max(32, Math.ceil(afp.precision * 0.16));
  const gammaFp = (hInput && hInput.gammaFp) ?? computeEulerGammaAFP(ctx, besselM);

  let phiExponentFp;
  if (gammaPhiRatio || invLnPhiRatio) {
    const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
    const [gamN, gamD] = normalizeRatioPair(gammaPhiRatio, DEFAULT_GAMMA_PHI_RATIO);
    const scaledH = afp.div(hFp * BigInt(invN), afp.fromInt(BigInt(invD)));
    const gamPhiFp = afp.div(afp.fromInt(BigInt(gamN)), afp.fromInt(BigInt(gamD)));
    phiExponentFp = scaledH - gamPhiFp;
  } else {
    phiExponentFp = afp.div(hFp - gammaFp, lnPhiFp);
  }

  let xFp = afp.gExp(phiExponentFp - afp.C_QBITS_OFFSET_FIXED) - (afp.ONE >> 1n);
  for (let step = 0; step < refineSteps; step++) {
    const invX = afp.div(afp.ONE, xFp);
    const invX2 = afp.multiply(invX, invX);
    const hx = lnFp(xFp) + gammaFp + (invX >> 1n) - invX2 / 12n + afp.multiply(invX2, invX2) / 120n;
    const psi1 = invX - (invX2 >> 1n) + afp.multiply(invX, invX2) / 6n;
    xFp -= afp.div(hx - hFp, psi1);
  }
  const roundedBigInt = (xFp + (afp.ONE >> 1n)) >> BigInt(afp.precision);
  return { xFp, roundedBigInt, precision: afp.precision };
}

/**
 * O(1) Canonical Golden Logarithm of N!: fLog(N) = glog(N!) = log_phi(N!) - C.
 * Parameterized by invLnPhiRatio (default 20465/9848) and stirlingPhiRatio (default 15659/8200),
 * or exact float transcendentals when useExactTranscendental = true (default true for <1e-14 accuracy).
 */
export function fLog(N, options = {}) {
  const x = Number(N);
  if (!(x >= 0) || !Number.isFinite(x)) {
    throw new RangeError(`fLog requires finite N >= 0, got ${N}`);
  }
  const {
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    stirlingPhiRatio = DEFAULT_STIRLING_PHI_RATIO,
    useRationalBridge = false
  } = options;

  if (Number.isInteger(x) && x <= 20 && !useRationalBridge) {
    let f = 1;
    for (let k = 2; k <= x; k++) f *= k;
    return glog(f);
  }

  let shiftSumLn = 0;
  let m = x;
  while (m < 24) {
    m += 1;
    shiftSumLn += Math.log(m);
  }
  const invM = 1 / m;
  const invM2 = invM * invM;
  let p = invM;
  let series = 0;
  for (let k = 0; k < BERNOULLI_EVEN_F64.length; k++) {
    const m2 = 2 * (k + 1);
    series += (BERNOULLI_EVEN_F64[k] / (m2 * (m2 - 1))) * p;
    p *= invM2;
  }

  if (useRationalBridge) {
    const invLnPhi = evalFloatRatio(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
    const stirlingPhi = evalFloatRatio(stirlingPhiRatio, DEFAULT_STIRLING_PHI_RATIO);
    const lnPart = (m + 0.5) * Math.log(m) - m + series - shiftSumLn;
    return lnPart * invLnPhi + stirlingPhi - CONSTANT_C;
  }

  const lnFact = (m + 0.5) * Math.log(m) - m + HALF_LN_2PI + series - shiftSumLn;
  return lnFact / LOG_PHI - CONSTANT_C;
}

/**
 * O(1) Astrolarge Factorial Band Localization (fBandJump):
 * Given a positive value, BigInt X, or { goldenOrdinal: g }, jumps directly via Lambert-W + digamma Newton
 * steps to the exact integer N satisfying N! <= X < (N + 1)! and returns its sub-band coordinate theta in [0, 1).
 */
export function fBandJump(target, options = {}) {
  let gTarget;
  if (target && typeof target === 'object' && 'goldenOrdinal' in target) {
    gTarget = Number(target.goldenOrdinal);
  } else if (typeof target === 'bigint') {
    if (target < 1n) throw new RangeError('fBandJump requires target >= 1n');
    const bitLen = target.toString(2).length;
    const shift = Math.max(0, bitLen - 53);
    const top = Number(target >> BigInt(shift));
    const lnX = Math.log(top) + shift * Math.LN2;
    gTarget = lnX / LOG_PHI - CONSTANT_C;
  } else {
    const val = Number(target);
    if (!(val >= 1) || !Number.isFinite(val)) throw new RangeError(`fBandJump requires target >= 1, got ${target}`);
    gTarget = glog(val);
  }

  const lnX = (gTarget + CONSTANT_C) * LOG_PHI;
  if (lnX < Math.log(2)) {
    const g1 = fLog(1);
    const g2 = fLog(2);
    return {
      bandN: 1,
      gLogBandStart: g1,
      gLogBandEnd: g2,
      bandWidthOctaves: g2 - g1,
      subBandTheta: Math.max(0, (gTarget - g1) / (g2 - g1))
    };
  }

  let x;
  if (lnX < 20) {
    x = 2;
    while (fLog(x + 1) <= gTarget) x += 1;
  } else {
    const u = (lnX - HALF_LN_2PI) / Math.E;
    let w = Math.log(u) - Math.log(Math.log(u));
    for (let i = 0; i < 5; i++) {
      const ew = Math.exp(w);
      const f = w * ew - u;
      w -= f / (ew * (w + 1) - ((w + 2) * f) / (2 * w + 2));
    }
    x = (lnX - HALF_LN_2PI) / w - 0.5;
    for (let it = 0; it < 3; it++) {
      const fx = (fLog(x, options) - gTarget) * LOG_PHI;
      const dfx = Math.log(x) + 1 / (2 * x) - 1 / (12 * x * x);
      x -= fx / dfx;
    }
    x = Math.max(1, Math.floor(x));
    while (fLog(x, options) > gTarget && x > 1) x -= 1;
    while (fLog(x + 1, options) <= gTarget) x += 1;
  }

  const gStart = fLog(x, options);
  const gEnd = fLog(x + 1, options);
  const width = gEnd - gStart;
  return {
    bandN: x,
    gLogBandStart: gStart,
    gLogBandEnd: gEnd,
    bandWidthOctaves: width,
    subBandTheta: width > 0 ? (gTarget - gStart) / width : 0
  };
}

/**
 * Arbitrary-precision Factorial Golden Logarithm & Exponential (fLogAFP / fExpAFP) via AstrolargeFixedPointAdapter.
 * Below the unshifted Stokes threshold N <= 1455 (and with shift > 0 above it), round(afp.gExp(fLogAFP(N)))
 * recovers every exact integer bit of N! directly from Golden exponentiation.
 */
export function fLogAFP(N, options = {}) {
  const nInt = Number(N);
  if (!Number.isInteger(nInt) || nInt < 0) throw new RangeError('fLogAFP requires integer N >= 0');
  if (nInt <= 1) {
    const precision = options.precision || 128;
    const ctx = options._ctx || createHighPrecisionAFPContext(precision);
    return { gOrdFp: -ctx.afp.C_QBITS_OFFSET_FIXED, precision, ctx };
  }
  const approxBits = Math.ceil(((nInt + 0.5) * Math.log2(nInt) - nInt * Math.LOG2E + 2));
  const precision = options.precision || Math.max(256, approxBits * 2 + 128);
  const bernoulliTerms = options.bernoulliTerms || Math.max(40, Math.min(260, Math.ceil(approxBits * 0.16) + 16));
  const shift = options.shift ?? (nInt < 24 ? 24 - nInt : 0);
  ensureBernoulliBig(2 * bernoulliTerms);

  const ctx = options._ctx || createHighPrecisionAFPContext(precision);
  const { afp, lnFp, lnPhiFp, halfLn2PiFp } = ctx;
  const mInt = nInt + shift;
  const mFp = afp.fromInt(BigInt(mInt));
  let lnFact = afp.multiply(mFp + (afp.ONE >> 1n), lnFp(mFp)) - mFp + halfLn2PiFp;

  const invM = afp.div(afp.ONE, mFp);
  const invM2 = afp.multiply(invM, invM);
  let p = invM;
  let prevAbs = null;
  for (let k = 1; k <= bernoulliTerms; k++) {
    const [bn, bd] = _BERNOULLI_BIG_CACHE[2 * k];
    const term = afp.div(
      afp.multiply(afp.fromInt(bn), p),
      afp.fromInt(bd * BigInt(2 * k * (2 * k - 1)))
    );
    const absTerm = term < 0n ? -term : term;
    if (absTerm === 0n || (prevAbs !== null && absTerm > prevAbs)) break;
    lnFact += term;
    prevAbs = absTerm;
    p = afp.multiply(p, invM2);
  }
  for (let j = 1; j <= shift; j++) {
    lnFact -= lnFp(afp.fromInt(BigInt(nInt + j)));
  }
  const gOrdFp = afp.div(lnFact, lnPhiFp) - afp.C_QBITS_OFFSET_FIXED;
  return { gOrdFp, precision, ctx };
}

export function fExpAFP(N, options = {}) {
  const { gOrdFp, ctx } = fLogAFP(N, options);
  const { afp } = ctx;
  const estFp = afp.gExp(gOrdFp);
  return (estFp + (afp.ONE >> 1n)) >> BigInt(afp.precision);
}

/**
 * Continuous & integer Factorial Exponential fExp(N) = Gamma(N + 1) = N^_factorial via gexp(fLog(N)).
 * Exact for integers 0 <= N <= 20 in standard mode, and parameterized by invLnPhiRatio (20465/9848)
 * and stirlingPhiRatio (15659/8200) when useRationalBridge = true.
 */
export function fExp(N, options = {}) {
  const x = Number(N);
  if (!(x >= 0) || !Number.isFinite(x)) {
    throw new RangeError(`fExp requires finite N >= 0, got ${N}`);
  }
  if (Number.isInteger(x) && x <= 20 && !options.useRationalBridge) {
    let f = 1;
    for (let k = 2; k <= x; k++) f *= k;
    return f;
  }
  return gexp(fLog(x, options));
}

/**
 * Analytical inverse of fLog(x) on the principal branch x >= 1 (solving fLog(x, options) === gOrd).
 * Uses Lambert-W initial localization followed by exact harmonic digamma Newton polish
 * (d/dx ln(x_factorial) = psi(x + 1) = H_x - gamma from Section 3.1 of the whitepaper).
 */
export function fLogInv(gOrd, options = {}) {
  const gTarget = Number(gOrd);
  if (!Number.isFinite(gTarget)) {
    throw new RangeError(`fLogInv requires finite gOrd, got ${gOrd}`);
  }
  const {
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    stirlingPhiRatio = DEFAULT_STIRLING_PHI_RATIO,
    useRationalBridge = false,
    refineSteps = 5
  } = options;

  const invLnPhi = useRationalBridge ? evalFloatRatio(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO) : 1 / LOG_PHI;
  const lnX = (gTarget + CONSTANT_C) / invLnPhi;
  if (lnX <= 0) return 1;

  let x;
  if (lnX < 18) {
    let lo = 1;
    let hi = 22;
    for (let i = 0; i < 36; i++) {
      const mid = 0.5 * (lo + hi);
      if (fLog(mid, options) < gTarget) lo = mid;
      else hi = mid;
    }
    x = 0.5 * (lo + hi);
  } else {
    const halfLn2Pi = useRationalBridge
      ? evalFloatRatio(stirlingPhiRatio, DEFAULT_STIRLING_PHI_RATIO) / invLnPhi
      : HALF_LN_2PI;
    const u = Math.max(0.5, (lnX - halfLn2Pi) / Math.E);
    let w = Math.log(u) - Math.log(Math.max(1e-9, Math.log(Math.max(1.0001, u))));
    for (let i = 0; i < 5; i++) {
      const ew = Math.exp(w);
      const f = w * ew - u;
      w -= f / (ew * (w + 1) - ((w + 2) * f) / (2 * w + 2));
    }
    x = Math.max(1, (lnX - halfLn2Pi) / w - 0.5);
  }

  for (let step = 0; step < refineSteps; step++) {
    const errLn = (fLog(x, options) - gTarget) / invLnPhi;
    const psiXPlus1 = hLog(x, options) - EULER_GAMMA;
    if (!(psiXPlus1 > 1e-12)) break;
    x = Math.max(0.5, x - errLn / psiXPlus1);
  }
  return x;
}

/**
 * Base-Factorial Logarithm factLog(X) & Exponential factExp(x) inverse pair:
 *  - factExp(x) maps x -> Gamma(x + 1) = x_factorial (e.g. factExp(5) === 120)
 *  - factLog(X) maps X -> x >= 1 such that Gamma(x + 1) = X (e.g. factLog(120) === 5),
 *    accepting finite Numbers >= 1, arbitrary-bit BigInts >= 1n, or { goldenOrdinal: g }.
 */
export const factExp = fExp;

export function factLog(target, options = {}) {
  let gTarget;
  if (target && typeof target === 'object' && 'goldenOrdinal' in target) {
    gTarget = Number(target.goldenOrdinal);
  } else if (typeof target === 'bigint') {
    if (target < 1n) throw new RangeError('factLog requires target >= 1n');
    if (target === 1n) return 1;
    const bitLen = target.toString(2).length;
    const shift = Math.max(0, bitLen - 53);
    const top = Number(target >> BigInt(shift));
    const invLnPhi = options.useRationalBridge
      ? evalFloatRatio(options.invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO)
      : 1 / LOG_PHI;
    const lnX = Math.log(top) + shift * Math.LN2;
    gTarget = lnX * invLnPhi - CONSTANT_C;
  } else {
    const val = Number(target);
    if (!(val >= 1) || !Number.isFinite(val)) {
      throw new RangeError(`factLog requires target >= 1, got ${target}`);
    }
    if (val === 1) return 1;
    gTarget = options.useRationalBridge
      ? eLog(val, options) * evalFloatRatio(options.invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO) - CONSTANT_C
      : glog(val);
  }
  return fLogInv(gTarget, options);
}

/**
 * Arbitrary-precision Natural Logarithm eLogAFP(X) & Exponential eExpAFP(y) over BigInt
 * backed by AstrolargeFixedPointAdapter (optionally parameterized by invLnPhiRatio = [20465n, 9848n] or custom).
 */
export function eLogAFP(X, options = {}) {
  const {
    invLnPhiRatio = null,
    precision: optPrec = null
  } = options;
  const xBig = typeof X === 'bigint' ? X : null;
  const approxBits = xBig ? xBig.toString(2).length : 64;
  const precision = optPrec || Math.max(256, approxBits + 128);
  const ctx = options._ctx || createHighPrecisionAFPContext(precision);
  const { afp, lnPhiFp } = ctx;

  const valFp = (X && typeof X === 'object' && 'xFp' in X)
    ? X.xFp
    : (typeof X === 'bigint' && options.isFixedPoint ? X : afp.fromInt(BigInt(X)));
  if (valFp <= 0n) throw new RangeError('eLogAFP requires positive argument');

  const logPhiFp = afp.gLog(valFp) + afp.C_QBITS_OFFSET_FIXED;
  let lnValFp;
  if (invLnPhiRatio) {
    const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
    lnValFp = afp.scaleByRatio(logPhiFp, invD, invN);
  } else {
    lnValFp = afp.multiply(logPhiFp, lnPhiFp);
  }
  return { lnFp: lnValFp, precision, ctx };
}

export function eExpAFP(yInput, options = {}) {
  const {
    invLnPhiRatio = null,
    precision = 384
  } = options;
  const ctx = (yInput && typeof yInput === 'object' && yInput.ctx) || options._ctx || createHighPrecisionAFPContext(precision);
  const { afp, lnPhiFp } = ctx;
  const yFp = typeof yInput === 'bigint'
    ? (options.isFixedPoint ? yInput : afp.fromInt(yInput))
    : yInput.lnFp;

  let phiExpFp;
  if (invLnPhiRatio) {
    const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
    phiExpFp = afp.scaleByRatio(yFp, invN, invD);
  } else {
    phiExpFp = afp.div(yFp, lnPhiFp);
  }
  const xFp = afp.gExp(phiExpFp - afp.C_QBITS_OFFSET_FIXED);
  const roundedBigInt = (xFp + (afp.ONE >> 1n)) >> BigInt(afp.precision);
  return { xFp, roundedBigInt, precision: afp.precision, ctx };
}

/**
 * Arbitrary-precision Base-Factorial Logarithm factLogAFP(X) & Exponential factExpAFP(N).
 * Given X >= 1n (such as 100_factorial), recovers exact integer bandN and fixed-point xFp satisfying xFp_factorial = X.
 */
export const factExpAFP = fExpAFP;

export function factLogAFP(X, options = {}) {
  const xBig = BigInt(X);
  if (xBig < 1n) throw new RangeError('factLogAFP requires X >= 1n');
  const precision = options.precision || Math.max(256, xBig.toString(2).length + 128);
  const ctx = options._ctx || createHighPrecisionAFPContext(precision);
  const { afp, lnFp, halfLn2PiFp } = ctx;
  if (xBig === 1n) {
    return { xFp: afp.ONE, roundedBigInt: 1n, bandN: 1, precision, ctx };
  }

  const bandInfo = fBandJump(xBig);
  const seedFloat = factLog(xBig);
  const seedScaled = BigInt(Math.round(seedFloat * 65536));
  let curXFp = (seedScaled * afp.ONE) >> 16n;
  const targetLnFp = lnFp(afp.fromInt(xBig));
  const gammaFp = computeEulerGammaAFP(ctx, Math.max(32, Math.ceil(precision * 0.16)));
  const refineSteps = options.refineSteps ?? 3;
  ensureBernoulliBig(32);

  const evalLnGammaPlus1Fp = (valFp) => {
    let shiftSum = 0n;
    let mFp = valFp;
    const minMFp = afp.fromInt(24n);
    while (mFp < minMFp) {
      mFp += afp.ONE;
      shiftSum += lnFp(mFp);
    }
    let res = afp.multiply(mFp + (afp.ONE >> 1n), lnFp(mFp)) - mFp + halfLn2PiFp;
    const invM = afp.div(afp.ONE, mFp);
    const invM2 = afp.multiply(invM, invM);
    let p = invM;
    for (let k = 1; k <= 12; k++) {
      const [bn, bd] = _BERNOULLI_BIG_CACHE[2 * k];
      const term = afp.div(afp.multiply(afp.fromInt(bn), p), afp.fromInt(bd * BigInt(2 * k * (2 * k - 1))));
      if (term === 0n) break;
      res += term;
      p = afp.multiply(p, invM2);
    }
    return res - shiftSum;
  };

  const evalPsiPlus1Fp = (valFp) => {
    let tail = 0n;
    let mFp = valFp;
    const minMFp = afp.fromInt(24n);
    while (mFp < minMFp) {
      mFp += afp.ONE;
      tail -= afp.div(afp.ONE, mFp);
    }
    const invM = afp.div(afp.ONE, mFp);
    const invM2 = afp.multiply(invM, invM);
    let p = invM2;
    let series = 0n;
    for (let k = 1; k <= 10; k++) {
      const [bn, bd] = _BERNOULLI_BIG_CACHE[2 * k];
      const term = afp.div(afp.multiply(afp.fromInt(bn), p), afp.fromInt(bd * BigInt(2 * k)));
      if (term === 0n) break;
      series -= term;
      p = afp.multiply(p, invM2);
    }
    return lnFp(mFp) + (invM >> 1n) + series + tail;
  };

  for (let step = 0; step < refineSteps; step++) {
    const fx = evalLnGammaPlus1Fp(curXFp) - targetLnFp;
    const dfx = evalPsiPlus1Fp(curXFp);
    if (dfx <= 0n) break;
    curXFp -= afp.div(fx, dfx);
  }
  const roundedBigInt = (curXFp + (afp.ONE >> 1n)) >> BigInt(precision);
  return { xFp: curXFp, roundedBigInt, bandN: bandInfo.bandN, gammaFp, precision, ctx };
}

/**
 * Even-Fibonacci phi^2 Harmonic Chord Packer & O(M) Greedy Peeler.
 * Encodes arbitrary subsets of {1/F_4, 1/F_6, ..., 1/F_{2M+2}} plus a continuous sub-band value u in [0, 1)
 * inside the guaranteed (1 - phi^-1) / F_{2q} = 0.382 / F_{2q} non-overlapping gap.
 */
function buildFibTableF64(maxIndex) {
  const f = new Float64Array(maxIndex + 1);
  f[1] = 1;
  if (maxIndex >= 2) f[2] = 1;
  for (let i = 3; i <= maxIndex; i++) f[i] = f[i - 1] + f[i - 2];
  return f;
}

export function packEvenFibHarmonicChord(activeFibIndices, options = {}) {
  const maxChannels = options.maxChannels || 15;
  const subBandUnit = options.subBandUnit || 0;
  if (!(subBandUnit >= 0 && subBandUnit < 1)) {
    throw new RangeError('subBandUnit must be in [0, 1)');
  }
  const maxFibIdx = 4 + 2 * maxChannels;
  const fibs = buildFibTableF64(maxFibIdx + 2);
  let signal = 0;
  const sorted = [...activeFibIndices].sort((a, b) => a - b);
  for (const q of sorted) {
    if (q < 4 || q % 2 !== 0 || q > 2 + 2 * maxChannels) {
      throw new RangeError(`Even Fibonacci index out of range [4..${2 + 2 * maxChannels}]: ${q}`);
    }
    signal += 1 / fibs[q];
  }
  const subBandScale = 0.25 / fibs[maxFibIdx];
  signal += subBandUnit * subBandScale;
  return { signal, maxChannels, subBandScale };
}

export function peelEvenFibHarmonicChord(signal, options = {}) {
  const maxChannels = options.maxChannels || 15;
  const maxFibIdx = 4 + 2 * maxChannels;
  const fibs = buildFibTableF64(maxFibIdx + 2);
  const subBandScale = 0.25 / fibs[maxFibIdx];
  const evenQs = [];
  for (let c = 0; c < maxChannels; c++) evenQs.push(4 + 2 * c);

  let rem = Number(signal);
  const activeFibIndices = [];
  for (let i = 0; i < maxChannels; i++) {
    const q = evenQs[i];
    let maxTail = subBandScale;
    for (let j = i + 1; j < maxChannels; j++) {
      maxTail += 1 / fibs[evenQs[j]];
    }
    const threshold = 0.5 * (1 / fibs[q] + maxTail);
    if (rem >= threshold) {
      activeFibIndices.push(q);
      rem -= 1 / fibs[q];
    }
  }
  const subBandUnit = Math.max(0, Math.min(1, rem / subBandScale));
  return { activeFibIndices, residual: rem, subBandUnit };
}

// ============================================================================
// Pure-Integer Natural & General-Base Logarithms via Golden Constant C
// and Fibonacci-Band Harmonic Sums
// ============================================================================

function fibFloorIndexBigInt(Y) {
  if (Y < 1n) throw new RangeError('fibFloorIndexBigInt requires Y >= 1n');
  if (Y === 1n) return 2n;
  const bitLen = BigInt(Y.toString(2).length);
  // Since log2(phi) ≈ 0.69424, index n ≈ bitLen / 0.69424 + 1.672
  let lo = (bitLen * 1000n) / 695n;
  if (lo < 2n) lo = 2n;
  let hi = lo + 8n;
  while (fastFibPairBigInt(hi)[0] <= Y) {
    lo = hi;
    hi += 8n;
  }
  while (lo + 1n < hi) {
    const mid = (lo + hi) >> 1n;
    if (fastFibPairBigInt(mid)[0] <= Y) lo = mid;
    else hi = mid;
  }
  return lo;
}

function bigIntPow(base, exp) {
  let result = 1n;
  let b = base;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result *= b;
    e >>= 1n;
    if (e > 0n) b *= b;
  }
  return result;
}

/**
 * Pure-integer derivation of ln(phi) directly from summing unit reciprocals across the paired
 * Fibonacci [F_n + 1 .. F_{n+1}] and Lucas [L_n + 1 .. L_{n+1}] harmonic bands (where gamma and
 * the O(phi^-2n) Binet conjugate defect both cancel via F_n * L_n = F_{2n}), plus Euclidean
 * continued-fraction extraction of Sturmian integer ratios for 1 / ln(phi) (including 20465 / 9848).
 */
export function deriveFibonacciHarmonicLnPhi(fibBandIndex = 15, maxConvergents = 12) {
  const n = BigInt(fibBandIndex);
  if (n < 3n) throw new RangeError('fibBandIndex must be >= 3');
  const [fnMinus1, fn] = fastFibPairBigInt(n - 1n);
  const fnPlus1 = fnMinus1 + fn;
  const ln = 2n * fnPlus1 - fn;
  const lnPlus1 = 2n * fn + fnPlus1;

  const SCALE = 1n << 128n;
  const harmonicWindowScaled = (A, B) => {
    let s = 0n;
    for (let k = A + 1n; k <= B; k++) {
      s += (SCALE + (k >> 1n)) / k;
    }
    s += SCALE / (2n * A) - SCALE / (2n * B);
    s += SCALE / (12n * B * B) - SCALE / (12n * A * A);
    s -= SCALE / (120n * B ** 4n) - SCALE / (120n * A ** 4n);
    return s;
  };

  const dualScaled = (harmonicWindowScaled(fn, fnPlus1) + harmonicWindowScaled(ln, lnPlus1)) >> 1n;
  const g = _gcdBig(dualScaled, SCALE);
  const lnPhiNum = dualScaled / g;
  const lnPhiDen = SCALE / g;

  // Continued fraction of 1 / ln(phi) ≈ lnPhiDen / lnPhiNum
  let a = lnPhiDen;
  let b = lnPhiNum;
  let p0 = 0n, p1 = 1n;
  let q0 = 1n, q1 = 0n;
  const convergents = [];
  for (let i = 0; i < maxConvergents && b !== 0n; i++) {
    const q = a / b;
    const r = a % b;
    const pNext = q * p1 + p0;
    const qNext = q * q1 + q0;
    convergents.push({ index: i, partialQuotient: Number(q), num: pNext, den: qNext });
    p0 = p1; p1 = pNext;
    q0 = q1; q1 = qNext;
    a = b; b = r;
  }
  const approxLnPhi = Number((lnPhiNum << 53n) / lnPhiDen) / 9007199254740992;
  return {
    fibBandIndex: Number(fibBandIndex),
    lnPhiRational: [lnPhiNum, lnPhiDen],
    invLnPhiConvergents: convergents,
    approxLnPhi
  };
}

/**
 * Pure-BigInt Golden Logarithm & Canonical Ordinal extraction (zero floating-point ops):
 * Uses amplified Fibonacci index differences I(X^(2K)) - I(X^K) where C cancels identically,
 * and 2*I(X^K) - I(X^(2K)) recovers the universal Golden phase constant C.
 */
export function integerGoldenOrdinalBigInt(X, options = {}) {
  const xBig = BigInt(X);
  if (xBig < 1n) throw new RangeError('integerGoldenOrdinalBigInt requires X >= 1n');
  const ampPowerBits = BigInt(options.ampPowerBits ?? 8);
  const K = 1n << ampPowerBits;
  if (xBig === 1n) {
    const i5 = fibFloorIndexBigInt(bigIntPow(5n, K));
    const cNum = 4n * K - i5;
    const cDen = 2n * K;
    return {
      logPhiRational: [0n, 1n],
      ordinalRational: [-cNum, cDen],
      cRational: [cNum, cDen],
      K
    };
  }
  // Normalize huge X by powers of phi^m (Fibonacci division) if bitLength * 2K would be large
  let baseShiftM = 0n;
  let reducedX = xBig;
  const bitLen = xBig.toString(2).length;
  if (bitLen > 64) {
    baseShiftM = fibFloorIndexBigInt(xBig) - 2n;
  }

  let logPhiNum;
  let logPhiDen;
  if (baseShiftM === 0n) {
    const xK = bigIntPow(reducedX, K);
    const x2K = xK * xK;
    const idxK = fibFloorIndexBigInt(xK);
    const idx2K = fibFloorIndexBigInt(x2K);
    logPhiNum = idx2K - idxK;
    logPhiDen = K;
  } else {
    // Scale residual X / F_{m+2} into fixed integer window Q = 2^64, raise to K, and locate in Fibonacci lattice
    const [fm2] = fastFibPairBigInt(baseShiftM + 2n);
    const scaleBits = 64n;
    const qFixed = (xBig << scaleBits) / fm2;
    const qK = bigIntPow(qFixed, K);
    const twoPowScaleK = 1n << (scaleBits * K);
    const idxNum = fibFloorIndexBigInt(qK);
    const idxDen = fibFloorIndexBigInt(twoPowScaleK);
    // idxNum - idxDen ≈ K * log_phi(X / F_{m+2}) = K * (lg(X) - m)
    const i5 = fibFloorIndexBigInt(bigIntPow(5n, K));
    // log_phi(X) = m + (idxNum - idxDen)/K + (2 - C) - ... wait: F_{m+2} ≈ phi^(m+2)/sqrt(5), so log_phi(F_{m+2}) = m + C!
    // Therefore log_phi(X) = m + C + (idxNum - idxDen)/K!
    const cNum = 4n * K - i5;
    // m + cNum/(2K) + (idxNum - idxDen)/K = (2K*m + cNum + 2*(idxNum - idxDen)) / (2K)
    logPhiNum = 2n * K * baseShiftM + cNum + 2n * (idxNum - idxDen);
    logPhiDen = 2n * K;
  }

  const i5 = fibFloorIndexBigInt(bigIntPow(5n, K));
  const cNum = 4n * K - i5;
  const cDen = 2n * K;
  const gLog = _gcdBig(logPhiNum, logPhiDen);
  logPhiNum /= gLog;
  logPhiDen /= gLog;

  // ordinal = log_phi(X) - C
  const ordRawNum = logPhiNum * cDen - cNum * logPhiDen;
  const ordRawDen = logPhiDen * cDen;
  const gOrd = _gcdBig(ordRawNum, ordRawDen);
  return {
    logPhiRational: [logPhiNum, logPhiDen],
    ordinalRational: [ordRawNum / gOrd, ordRawDen / gOrd],
    cRational: [cNum / _gcdBig(cNum, cDen), cDen / _gcdBig(cNum, cDen)],
    K
  };
}

/**
 * Pure-Integer Natural Logarithm ln_Z(X) (zero floating-point ops):
 * Maps integer X through the canonical Golden ordinal + C and multiplies by the rational harmonic
 * bridge Q / P ≈ ln(phi) (defaulting to 9848 / 20465, the exact inverse of 20465 / 9848).
 */
export function integerNaturalLog(X, options = {}) {
  const {
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    ampPowerBits = 9,
    scaleBits = 64
  } = options;
  const [invNum, invDen] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
  const lnPhiNum = BigInt(invDen);
  const lnPhiDen = BigInt(invNum);
  const { logPhiRational, ordinalRational, cRational } = integerGoldenOrdinalBigInt(X, { ampPowerBits });
  const rawNum = logPhiRational[0] * lnPhiNum;
  const rawDen = logPhiRational[1] * lnPhiDen;
  const g = _gcdBig(rawNum, rawDen);
  const num = rawNum / g;
  const den = rawDen / g;
  const fixedValue = (num << BigInt(scaleBits)) / den;
  return {
    rational: [num, den],
    fixedValue,
    scaleBits,
    approxFloat: Number(num) / Number(den),
    ordinalRational,
    cRational
  };
}

/**
 * General Pure-Integer Base-b Logarithm log_b(X) for any integer base b >= 2:
 * Both X and b map onto the same Golden ordinal lattice via C, dividing out ln(phi) identically!
 */
export function integerBaseLog(X, base = 2n, options = {}) {
  const bBig = BigInt(base);
  if (bBig < 2n) throw new RangeError('integerBaseLog requires integer base >= 2');
  const ampPowerBits = options.ampPowerBits ?? 9;
  const scaleBits = options.scaleBits ?? 64;
  const xOrd = integerGoldenOrdinalBigInt(X, { ampPowerBits });
  const bOrd = integerGoldenOrdinalBigInt(bBig, { ampPowerBits });
  const rawNum = xOrd.logPhiRational[0] * bOrd.logPhiRational[1];
  const rawDen = xOrd.logPhiRational[1] * bOrd.logPhiRational[0];
  const g = _gcdBig(rawNum, rawDen);
  const num = rawNum / g;
  const den = rawDen / g;
  const fixedValue = (num << BigInt(scaleBits)) / den;
  return {
    rational: [num, den],
    fixedValue,
    scaleBits,
    approxFloat: Number(num) / Number(den)
  };
}

function isqrtBigInt(n) {
  if (n <= 0n) return 0n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const nx = (x + n / x) >> 1n;
    if (nx >= x) return x;
    x = nx;
  }
}

/**
 * Pure-integer Sturmian continued-fraction derivation of Base-2 <-> Base-Phi ratios
 * log_phi(2) = 1 / log_2(phi) (including 10698/7427 and 9148265/6351109).
 * Uses exclusively integer Fibonacci ratios F_{k+1} / F_k and binary squaring (zero sqrt, zero floats),
 * or pure amplified Fibonacci index differences I(2^(2K)) - I(2^K) when useIndexShift = true.
 */
export function deriveBase2PhiRatios(options = {}) {
  const maxConvergents = options.maxConvergents ?? 18;
  let num;
  let den;
  if (options.useIndexShift) {
    const ampPowerBits = BigInt(options.ampPowerBits ?? 15);
    const K = 1n << ampPowerBits;
    const idxPow2 = (expBits) => {
      if (expBits === 0n) return 2n;
      if (expBits === 1n) return 3n;
      if (expBits === 3n) return 6n;
      let lo = (expBits * 1000n) / 695n;
      if (lo < 2n) lo = 2n;
      let hi = lo + 12n;
      while ((fastFibPairBigInt(hi)[0] >> expBits) === 0n) {
        lo = hi;
        hi += 12n;
      }
      while (lo + 1n < hi) {
        const mid = (lo + hi) >> 1n;
        if ((fastFibPairBigInt(mid)[0] >> expBits) === 0n) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    num = idxPow2(K << 1n) - idxPow2(K);
    den = K;
  } else {
    const prec = BigInt(options.precisionBits ?? (options.ampPowerBits ? Math.max(64, Number(options.ampPowerBits) * 4) : 128));
    // Pure Fibonacci integer ratio F_{k+1} / F_k matches phi to > prec bits (zero sqrt, zero floats)
    const fibK = (prec * 3n) / 4n + 16n;
    const [fK, fKp1] = fastFibPairBigInt(fibK);
    let y = 2n << prec; // 2.0 in Q_prec
    let acc = 0n;
    for (let i = 0n; i <= prec; i++) {
      if (y * fK >= (fKp1 << prec)) {
        acc |= 1n << (prec - i);
        y = (y * fK) / fKp1;
      }
      if (i < prec) {
        y = (y * y) >> prec;
      }
    }
    num = acc;
    den = 1n << prec;
  }

  const g = _gcdBig(num, den);
  const redNum = num / g;
  const redDen = den / g;

  let a = redNum;
  let b = redDen;
  let p0 = 0n, p1 = 1n;
  let q0 = 1n, q1 = 0n;
  const convergents = [];
  for (let i = 0; i < maxConvergents && b !== 0n; i++) {
    const q = a / b;
    const r = a % b;
    const pNext = q * p1 + p0;
    const qNext = q * q1 + q0;
    convergents.push({
      index: i,
      partialQuotient: Number(q),
      logPhi2Ratio: [pNext, qNext],
      log2PhiRatio: [qNext, pNext]
    });
    p0 = p1; p1 = pNext;
    q0 = q1; q1 = qNext;
    a = b; b = r;
  }
  return {
    logPhi2Rational: [redNum, redDen],
    log2PhiRational: [redDen, redNum],
    convergents
  };
}

/**
 * Pure-BigInt evaluation of floor(2^scaleBits * phi^(expNum / expDen) + 0.5) using
 * centered high-index Fibonacci ratios F_{M+k+2} / F_{M+2} and the rational 5/21 Cayley
 * transform (1 + z) / (1 - z) with invLnPhiRatio (zero floats, zero sqrt, < 2 ppm error).
 */
function integerPhiPowScaledBigInt(expNumIn, expDenIn, scaleBits = 64, invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO) {
  let expNum = BigInt(expNumIn);
  let expDen = BigInt(expDenIn);
  if (expDen < 0n) {
    expNum = -expNum;
    expDen = -expDen;
  }
  if (expDen === 0n) throw new RangeError('Exponent denominator must be non-zero');
  const sBits = BigInt(scaleBits);
  const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);

  // Round to nearest integer k so residual f = rem / expDen lies in [-1/2, +1/2]
  let k = expNum / expDen;
  let rem = expNum % expDen;
  if (rem < 0n) {
    k -= 1n;
    rem += expDen;
  }
  if ((rem << 1n) > expDen) {
    k += 1n;
    rem -= expDen;
  }

  // w = 0.5 * f * ln(phi) = (rem * invD) / (2 * expDen * invN) in signed Q64 (|w| <= 0.1203)
  const ONE64 = 1n << 64n;
  const wQ64 = ((rem * BigInt(invD)) << 63n) / (expDen * BigInt(invN));

  // Solve z * (1 + z^2 / 3 + (5 / 21) * z^4) = w in signed Q64 via 3 Newton steps
  let z = wQ64;
  for (let it = 0; it < 3; it++) {
    const z2 = (z * z) >> 64n;
    const z4 = (z2 * z2) >> 64n;
    const poly = ONE64 + z2 / 3n + (5n * z4) / 21n;
    const fz = (z * poly) / ONE64 - wQ64;
    const dfz = ONE64 + z2 + (25n * z4) / 21n;
    z -= (fz << 64n) / dfz;
  }

  const baseIdx = (sBits > 96n ? sBits : 96n) + (k < 0n ? -k : 0n) + 16n;
  const [, fNum] = fastFibPairBigInt(baseIdx + k + 1n); // F_{baseIdx + k + 2}
  const [, fDen] = fastFibPairBigInt(baseIdx + 1n);     // F_{baseIdx + 2}

  const totalNum = (fNum * (ONE64 + z)) << sBits;
  const totalDen = fDen * (ONE64 - z);
  return (totalNum + (totalDen >> 1n)) / totalDen;
}

/**
 * Pure-Integer Natural Exponential e^(yNum / yDen) (zero floating-point ops):
 * Converts rational exponent y = yNum / yDen to Base-Phi via Sturmian 20465 / 9848 (or custom ratio)
 * and evaluates phi^(y * P / Q) purely via Fibonacci fast-doubling ratios.
 */
export function integerNaturalExp(yNum, yDen = 1n, options = {}) {
  const {
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    scaleBits = 64
  } = options;
  const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
  const expPhiNum = BigInt(yNum) * BigInt(invN);
  const expPhiDen = BigInt(yDen) * BigInt(invD);
  const sBits = BigInt(scaleBits);
  const fixedValue = integerPhiPowScaledBigInt(expPhiNum, expPhiDen, scaleBits, invLnPhiRatio);
  const roundedBigInt = (fixedValue + (1n << (sBits - 1n))) >> sBits;
  return {
    fixedValue,
    roundedBigInt,
    scaleBits,
    phiExponentRational: [expPhiNum, expPhiDen]
  };
}

/**
 * Pure-Integer Harmonic Logarithm H_N & Harmonic Exponential H^{-1}(hNum / hDen) (zero floating-point ops):
 *  - For N <= 64, accumulates the exact reduced rational fraction sum_{k=1}^N 1/k = [num, den].
 *  - For N > 64 (including astrolarge BigInts), combines integerNaturalLog(N) + rational gamma + Bernoulli tail.
 *  - integerHarmonicExp inverts rational h = hNum / hDen via 20465/9848 and 968/807 with zero floats.
 */
export function integerHarmonicLog(N, options = {}) {
  const nBig = BigInt(N);
  if (nBig < 0n) throw new RangeError('integerHarmonicLog requires N >= 0n');
  const scaleBits = options.scaleBits ?? 64;
  const sBits = BigInt(scaleBits);
  if (nBig === 0n) {
    return { rational: [0n, 1n], fixedValue: 0n, scaleBits };
  }
  if (nBig <= 64n && !options.forceAsymptotic) {
    let num = 0n;
    let den = 1n;
    for (let k = 1n; k <= nBig; k++) {
      const nextN = num * k + den;
      const nextD = den * k;
      const g = _gcdBig(nextN, nextD);
      num = nextN / g;
      den = nextD / g;
    }
    const fixedValue = ((num << sBits) + (den >> 1n)) / den;
    return { rational: [num, den], fixedValue, scaleBits };
  }

  const {
    gammaPhiRatio = DEFAULT_GAMMA_PHI_RATIO,
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    ampPowerBits = 10
  } = options;
  const [gamN, gamD] = normalizeRatioPair(gammaPhiRatio, DEFAULT_GAMMA_PHI_RATIO);
  const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);
  const lnN = integerNaturalLog(nBig, { invLnPhiRatio, ampPowerBits, scaleBits });

  // gamma = (gamN / gamD) * (invD / invN)
  const gamNum = BigInt(gamN) * BigInt(invD);
  const gamDen = BigInt(gamD) * BigInt(invN);

  // Sum ln(N) + gamma + 1/(2N) - 1/(12N^2) in rational form
  const addRat = ([aN, aD], [bN, bD]) => {
    const rN = aN * bD + bN * aD;
    const rD = aD * bD;
    const g = _gcdBig(rN, rD);
    return [rN / g, rD / g];
  };
  let cur = addRat(lnN.rational, [gamNum, gamDen]);
  cur = addRat(cur, [1n, 2n * nBig]);
  cur = addRat(cur, [-1n, 12n * nBig * nBig]);
  const fixedValue = ((cur[0] << sBits) + (cur[1] >> 1n)) / cur[1];
  return { rational: cur, fixedValue, scaleBits };
}

export function integerHarmonicExp(hNum, hDen = 1n, options = {}) {
  const {
    gammaPhiRatio = DEFAULT_GAMMA_PHI_RATIO,
    invLnPhiRatio = DEFAULT_INV_LN_PHI_RATIO,
    scaleBits = 64
  } = options;
  const [gamN, gamD] = normalizeRatioPair(gammaPhiRatio, DEFAULT_GAMMA_PHI_RATIO);
  const [invN, invD] = normalizeRatioPair(invLnPhiRatio, DEFAULT_INV_LN_PHI_RATIO);

  // phiExp = (hNum / hDen) * (invN / invD) - (gamN / gamD)
  const term1N = BigInt(hNum) * BigInt(invN);
  const term1D = BigInt(hDen) * BigInt(invD);
  const gN = BigInt(gamN);
  const gD = BigInt(gamD);
  const expNum = term1N * gD - gN * term1D;
  const expDen = term1D * gD;

  const sBits = BigInt(scaleBits);
  const halfScaled = 1n << (sBits - 1n);
  const phiPowScaled = integerPhiPowScaledBigInt(expNum, expDen, scaleBits, invLnPhiRatio);
  const fixedValue = phiPowScaled > halfScaled ? (phiPowScaled - halfScaled) : 0n;
  const roundedBigInt = (fixedValue + halfScaled) >> sBits;
  return {
    fixedValue,
    roundedBigInt,
    scaleBits
  };
}

/**
 * Pure-Integer Factorial Exponential N -> N_factorial and Base-Factorial Logarithm X -> { bandN, subBandRational }
 * using zero floating-point operations.
 */
export function integerFactorialExp(N) {
  const nBig = BigInt(N);
  if (nBig < 0n) throw new RangeError('integerFactorialExp requires N >= 0n');
  let prod = 1n;
  for (let k = 2n; k <= nBig; k++) prod *= k;
  return prod;
}

export function integerFactorialLog(X, options = {}) {
  const xBig = BigInt(X);
  if (xBig < 1n) throw new RangeError('integerFactorialLog requires X >= 1n');
  const scaleBits = options.scaleBits ?? 64;
  const sBits = BigInt(scaleBits);

  let n = 1n;
  let curFact = 1n;
  while (curFact * (n + 1n) <= xBig) {
    n += 1n;
    curFact *= n;
  }
  const nextFact = curFact * (n + 1n);
  const rem = xBig - curFact;
  const span = nextFact - curFact;
  const g = _gcdBig(rem, span);
  const subNum = rem / g;
  const subDen = span / g;
  const fixedValue = (n << sBits) + ((subNum << sBits) / subDen);
  return {
    bandN: n,
    exactMatch: rem === 0n,
    bandFactorial: curFact,
    nextFactorial: nextFact,
    subBandRational: [subNum, subDen],
    fixedValue,
    scaleBits
  };
}

export const toGolden = toGoldenLog;
export const fromGolden = fromGoldenLog;
export const quantizeLadders = quantizeGoldenHarmonicLadder;


