import AstrolargeFixedPointAdapter, { deriveGoldenDiscriminant } from '../afp.js';

/**
 * Base-Invariant Golden Logarithm Bridge, 56-ppm Rational 5/21 Parabolic gLog/gExp,
 * and Exact Harmonic Quantization Ladder (quantx).
 */

export const PHI = (1 + Math.sqrt(5)) / 2;
export const INV_PHI = PHI - 1; // 1 / phi = phi - 1
export const LOG_PHI = Math.log(PHI);
export const LOG2_PHI = Math.log2(PHI);
export const LOG10_PHI = Math.log10(PHI);

// Canonical Numerak Constant C = 2 - log_phi(sqrt(5)) in (0, 1), aligning lg(F_n) -> n - 2
export const CONSTANT_C = 2 - Math.log(5) / (2 * LOG_PHI);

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

/**
 * Arbitrary-precision Fixed-Point Golden Bridge backed by AstrolargeFixedPointAdapter (afp.js).
 */
export function deriveFixedPointGoldenBridge(precision = 128) {
  const adapter = new AstrolargeFixedPointAdapter({ precision });
  adapter.setGoldenContext();
  return {
    precision,
    adapter,
    phiFixed: adapter.PHI_FIXED,
    log2PhiFixed: adapter.LOG2_PHI_FIXED,
    invLog2PhiFixed: adapter.INV_LOG2_PHI_FIXED,
    cFixed: adapter.C_QBITS_OFFSET_FIXED,
    deltaFixed: deriveGoldenDiscriminant(precision),
    toGoldenLogFixed(intOrBigIntVal) {
      const vFp = adapter.fromInt(BigInt(intOrBigIntVal));
      return adapter.gLog(vFp);
    },
    fromGoldenLogFixed(ordinalFp) {
      return adapter.gExp(ordinalFp);
    }
  };
}

export const toGolden = toGoldenLog;
export const fromGolden = fromGoldenLog;
export const quantizeLadders = quantizeGoldenHarmonicLadder;
    
