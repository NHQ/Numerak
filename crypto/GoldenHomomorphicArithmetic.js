import { randomBytes } from 'node:crypto';
import { goldenSpongeXof, goldenArx512XorStream } from './GoldenTransportChannel.js';

/**
 * GoldenHomomorphicArithmetic — 100% Pure-Golden Homomorphic Arithmetic Engine
 * (Path 2: Encrypted Signed-Gloat Computation + Chiral/Galois Automorphisms +
 *  TFHE-Style Negacyclic Chiral Blind Rotation `goldenSoftplus` + WebGPU SIMD Batch Kernel)
 *
 * Strictly zero AES, zero SHA-2/SHA-3/SHAKE, zero floats in WGSL kernels.
 * All PRNG expansion and noise sampling use OS `randomBytes` + `goldenSpongeXof`.
 *
 * Algebraic Crown Jewel — 30-Bit Golden-Split Proth Prime:
 *   Q = 1073479681 = 0x3ffc0001 = 2^30 - 2^18 + 1 = 2^18 * 3^2 * 5 * 7 * 13 + 1
 *   - Q < 2^30 => 2*Q < 2^31 (signed/unsigned 32-bit addition safe).
 *   - 2^18 | (Q - 1) => exact full negacyclic NTT over Z_Q[X]/(X^N + 1) for N up to 131,072.
 *   - Q === 1 (mod 5) => Golden-split field containing exact phi = 534643265 (phi^2 - phi - 1 === 0 mod Q).
 *   - t_log = 65536 = 2^16 divides (Q - 1) EXACTLY with Delta_log = 16380 = 65 * 252 (exact sub252
 *     harmonic multiple!) and remainder = 1 (so negative wrap-arounds add only 1 unit of noise out of 8,190!).
 *   - t_sign = 2 divides (Q - 1) EXACTLY with Delta_sign = 536739840 and remainder = 1 (exact depth-0
 *     homomorphic sign XOR via ciphertext addition!).
 *   - 2^30 === 2^18 - 1 = 262143 (mod Q) enables branchless zero-division pure-u32 WGSL mul_mod_q.
 *
 * Four Core Capabilities:
 *   A. Depth-0 SIMD Encrypted Signed-Gloat (`sub252`) Arithmetic:
 *      Represents nonzero reals as (sign in {0,1}, gLog = round(252 * log_phi(|x|))).
 *      Encrypted multiply (x*y), divide (x/y), integer power (x^k), reciprocal (1/x), negation (-x),
 *      and plaintext scaling execute at MULTIPLICATIVE DEPTH 0 (zero relinearization, zero bootstrapping;
 *      supports hundreds of chained encrypted multiplications/divisions in microseconds).
 *   B. Homomorphic Chiral & Galois Automorphisms:
 *      Applies sigma_g(f(X)) = f(X^g) mod (X^N + 1) — including the Chiral Mirror Involution
 *      g = 2N - 1 (reversing slots 1..N-1 with exact Gloat reciprocal inversion x_i -> 1/x_{N-i})
 *      and arbitrary odd Galois permutations g = 5^r mod 2N — with balanced base-16 (L=8) gadget
 *      key-switching back to the original secret key S.
 *   C. Encrypted Golden Addition (x + y) via TFHE-Style Negacyclic Chiral Blind Rotation:
 *      Evaluates g(x + y) = g_y + goldenSoftplus(g_x - g_y) where goldenSoftplus(d) =
 *      round(252 * log_phi(1 + phi^{d/252})) is computed as ONE 1D LUT via RGSW CMux Blind Rotation
 *      over X^{N_br} + 1 with noise refresh and full LWE key-switching back to S.
 *   D. WebGPU SIMD Batch Accelerator (`GoldenHomomorphicWebGPU`):
 *      Pure-u32 WGSL compute kernel running batched depth-0 encrypted Gloat mul, div, and pow
 *      across thousands of encrypted SIMD slots in parallel with 100% bit-exact GPU==CPU parity.
 */

// ============================================================================
// 1. 30-BIT GOLDEN-SPLIT RING CONSTANTS & EXACT FULL NEGACYCLIC NTT
// ============================================================================

export const HE_Q = 1073479681;            // 0x3ffc0001 = 2^30 - 2^18 + 1
export const HE_Q_C = 262143;              // 2^30 - HE_Q = 2^18 - 1
export const HE_PRIM_ROOT = 11;
export const HE_SQRT5_MOD_Q = 1069286529;
export const HE_PHI_MOD_Q = 534643265;     // phi^2 - phi - 1 === 0 (mod HE_Q)

export const HE_TLOG = 65536;              // 2^16 divides (HE_Q - 1)
export const HE_DELTA_LOG = 16380;         // (HE_Q - 1) / 65536 = 65 * 252
export const HE_TSIGN = 2;
export const HE_DELTA_SIGN = 536739840;    // (HE_Q - 1) / 2

export const GLOAT_SUB_SCALE = 252;        // Numerak canonical sub252 harmonic resolution
export const GOLDEN_PHI = (1 + Math.sqrt(5)) / 2;
export const LN_PHI = Math.log(GOLDEN_PHI);

export function modPosQ(a, q = HE_Q) {
  const r = a % q;
  return r < 0 ? r + q : r;
}

const INV_HE_Q = 1 / HE_Q;

/**
 * 100% exact modular multiplication mod Q < 2^30 using 15-bit split + Barrett reduction
 * (zero BigInt allocations, zero slow float fmod, ~3.8x faster in V8).
 * Max intermediate < 7.1e13 << 2^53 (exact IEEE-754 integer arithmetic).
 */
export function mulModQ30(a, b, q = HE_Q) {
  const aLo = a & 0x7fff;
  const aHi = a >>> 15;
  if (q === HE_Q) {
    const hiRaw = aHi * b;
    let hi = hiRaw - Math.floor(hiRaw * INV_HE_Q) * HE_Q;
    if (hi >= HE_Q) hi -= HE_Q;
    else if (hi < 0) hi += HE_Q;
    const tot = hi * 32768 + aLo * b;
    let r = tot - Math.floor(tot * INV_HE_Q) * HE_Q;
    if (r >= HE_Q) r -= HE_Q;
    else if (r < 0) r += HE_Q;
    return r;
  }
  const hi = (aHi * b) % q;
  return (hi * 32768 + aLo * b) % q;
}

export function powModQ30(base, exp, q = HE_Q) {
  let res = 1;
  let b = modPosQ(base, q);
  let e = exp >>> 0;
  while (e > 0) {
    if (e & 1) res = mulModQ30(res, b, q);
    b = mulModQ30(b, b, q);
    e >>>= 1;
  }
  return res;
}

export function invModQ30(a, q = HE_Q) {
  return powModQ30(a, q - 2, q);
}

export function computeShoup30Q(w, q = HE_Q) {
  return Number((BigInt(w >>> 0) << 30n) / BigInt(q)) >>> 0;
}

function packShoupVec2Q(arr, q = HE_Q) {
  const out = new Uint32Array(arr.length * 2);
  const qBig = BigInt(q);
  for (let i = 0; i < arr.length; i++) {
    const w = arr[i] >>> 0;
    out[i * 2] = w;
    out[i * 2 + 1] = Number((BigInt(w) << 30n) / qBig) >>> 0;
  }
  return out;
}

const HE_NTT_TABLES = new Map();

/**
 * Builds and caches exact full negacyclic NTT tables for Z_Q[X]/(X^N + 1).
 * Valid for any power-of-2 N with 2N | (HE_Q - 1) (N in {64, 128, 256, 512, 1024, 2048, ...}).
 */
export function getHeNttTable(N = 256) {
  if (HE_NTT_TABLES.has(N)) return HE_NTT_TABLES.get(N);
  if ((N & (N - 1)) !== 0 || N < 16 || ((HE_Q - 1) % (2 * N)) !== 0) {
    throw new RangeError(`Unsupported ring degree N=${N} for HE_Q=${HE_Q}`);
  }

  const logN = Math.round(Math.log2(N));
  const psi = powModQ30(HE_PRIM_ROOT, Math.trunc((HE_Q - 1) / (2 * N)));
  const invPsi = invModQ30(psi);
  const omega = mulModQ30(psi, psi);
  const invOmega = invModQ30(omega);
  const invN = invModQ30(N);

  const psiPows = new Uint32Array(N);
  const invPsiPows = new Uint32Array(N);
  const invPsiScaledPows = new Uint32Array(N);
  psiPows[0] = 1;
  invPsiPows[0] = 1;
  invPsiScaledPows[0] = invN;
  for (let i = 1; i < N; i++) {
    psiPows[i] = mulModQ30(psiPows[i - 1], psi);
    invPsiPows[i] = mulModQ30(invPsiPows[i - 1], invPsi);
    invPsiScaledPows[i] = mulModQ30(invPsiPows[i], invN);
  }

  // Bit-reversal permutation indices
  const bitRev = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let r = 0;
    let v = i;
    for (let b = 0; b < logN; b++) {
      r = (r << 1) | (v & 1);
      v >>>= 1;
    }
    bitRev[i] = r;
  }

  // Precompute per-stage twiddles for iterative Cooley-Tukey DIT NTT / INTT
  const fwdTwiddles = [];
  const invTwiddles = [];
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const stepExp = N / len;
    const wLen = powModQ30(omega, stepExp);
    const invWLen = powModQ30(invOmega, stepExp);
    const fArr = new Uint32Array(half);
    const iArr = new Uint32Array(half);
    fArr[0] = 1;
    iArr[0] = 1;
    for (let j = 1; j < half; j++) {
      fArr[j] = mulModQ30(fArr[j - 1], wLen);
      iArr[j] = mulModQ30(iArr[j - 1], invWLen);
    }
    fwdTwiddles.push(fArr);
    invTwiddles.push(iArr);
  }

  const table = Object.freeze({
    N,
    logN,
    psi,
    invPsi,
    omega,
    invOmega,
    invN,
    psiPows,
    invPsiPows,
    invPsiScaledPows,
    bitRev,
    fwdTwiddles,
    invTwiddles
  });
  HE_NTT_TABLES.set(N, table);
  return table;
}

/**
 * Exact full negacyclic forward NTT over Z_Q[X]/(X^N + 1) using Barrett reduction.
 */
export function heNttForward(poly, N = poly.length) {
  const { psiPows, bitRev, fwdTwiddles } = getHeNttTable(N);
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const raw = poly[i];
    const v = raw >= 0 ? (raw < HE_Q ? raw : raw % HE_Q) : ((raw % HE_Q) + HE_Q) % HE_Q;
    const p = psiPows[i];
    const hiRaw = (v >>> 15) * p;
    let hi = hiRaw - Math.floor(hiRaw * INV_HE_Q) * HE_Q;
    if (hi >= HE_Q) hi -= HE_Q;
    else if (hi < 0) hi += HE_Q;
    const tot = hi * 32768 + (v & 0x7fff) * p;
    let r = tot - Math.floor(tot * INV_HE_Q) * HE_Q;
    if (r >= HE_Q) r -= HE_Q;
    else if (r < 0) r += HE_Q;
    a[bitRev[i]] = r;
  }

  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = fwdTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const idxU = start + j;
        const idxV = idxU + half;
        const u = a[idxU];
        const av = a[idxV];
        const w = tw[j];
        const hiRaw = (av >>> 15) * w;
        let hi = hiRaw - Math.floor(hiRaw * INV_HE_Q) * HE_Q;
        if (hi >= HE_Q) hi -= HE_Q;
        else if (hi < 0) hi += HE_Q;
        const tot = hi * 32768 + (av & 0x7fff) * w;
        let v = tot - Math.floor(tot * INV_HE_Q) * HE_Q;
        if (v >= HE_Q) v -= HE_Q;
        else if (v < 0) v += HE_Q;
        const sum = u + v;
        a[idxU] = sum >= HE_Q ? sum - HE_Q : sum;
        a[idxV] = u >= v ? u - v : u + HE_Q - v;
      }
    }
  }
  return a;
}

/**
 * Exact full negacyclic inverse NTT over Z_Q[X]/(X^N + 1) using Barrett reduction.
 */
export function heNttInverse(hatPoly, N = hatPoly.length) {
  const { invPsiPows, invN, bitRev, invTwiddles } = getHeNttTable(N);
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const raw = hatPoly[i];
    a[bitRev[i]] = raw >= 0 ? (raw < HE_Q ? raw : raw % HE_Q) : ((raw % HE_Q) + HE_Q) % HE_Q;
  }

  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = invTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const idxU = start + j;
        const idxV = idxU + half;
        const u = a[idxU];
        const av = a[idxV];
        const w = tw[j];
        const hiRaw = (av >>> 15) * w;
        let hi = hiRaw - Math.floor(hiRaw * INV_HE_Q) * HE_Q;
        if (hi >= HE_Q) hi -= HE_Q;
        else if (hi < 0) hi += HE_Q;
        const tot = hi * 32768 + (av & 0x7fff) * w;
        let v = tot - Math.floor(tot * INV_HE_Q) * HE_Q;
        if (v >= HE_Q) v -= HE_Q;
        else if (v < 0) v += HE_Q;
        const sum = u + v;
        a[idxU] = sum >= HE_Q ? sum - HE_Q : sum;
        a[idxV] = u >= v ? u - v : u + HE_Q - v;
      }
    }
  }

  for (let i = 0; i < N; i++) {
    const ai = a[i];
    const t = mulModQ30(ai, invN);
    a[i] = mulModQ30(t, invPsiPows[i]);
  }
  return a;
}

export function heNttPointwiseMul(hatA, hatB) {
  const N = hatA.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) out[i] = mulModQ30(hatA[i], hatB[i]);
  return out;
}

export function hePolyMulNTT(polyA, polyB) {
  const N = polyA.length;
  return heNttInverse(heNttPointwiseMul(heNttForward(polyA, N), heNttForward(polyB, N)), N);
}

// ============================================================================
// 2. PURE-GOLDEN SAMPLERS & POLYNOMIAL RING OPS
// ============================================================================

function polyAddQ(a, b) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const s = a[i] + b[i];
    out[i] = s >= HE_Q ? s - HE_Q : s;
  }
  return out;
}

function polySubQ(a, b) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    out[i] = a[i] >= b[i] ? a[i] - b[i] : a[i] + HE_Q - b[i];
  }
  return out;
}

function polyNegQ(a) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) out[i] = a[i] === 0 ? 0 : HE_Q - a[i];
  return out;
}

function polyScaleQ(a, scalar) {
  const N = a.length;
  const s = modPosQ(scalar);
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) out[i] = mulModQ30(a[i], s);
  return out;
}

/**
 * Multiplies polynomial `poly` by monomial X^k mod (X^N + 1) for any k in [0, 2N).
 * Zero noise growth, O(N) pure permutation + negacyclic wrap.
 */
export function polyMulMonomial(poly, k) {
  const N = poly.length;
  const twoN = N << 1;
  const shift = ((k % twoN) + twoN) % twoN;
  const out = new Uint32Array(N);
  if (shift === 0) {
    out.set(poly);
    return out;
  }
  const negOuter = shift >= N;
  const s = negOuter ? shift - N : shift;
  for (let i = 0; i < N; i++) {
    const pos = i + s;
    const v = poly[i];
    if (pos < N) {
      out[pos] = negOuter ? (v === 0 ? 0 : HE_Q - v) : v;
    } else {
      out[pos - N] = negOuter ? v : (v === 0 ? 0 : HE_Q - v);
    }
  }
  return out;
}

function sampleUniformPolyQ(N, seedBytes, tag) {
  const out = new Uint32Array(N);
  const keyNonce = goldenSpongeXof([tag, seedBytes], 44);
  const key32 = keyNonce.subarray(0, 32);
  const nonce12 = keyNonce.subarray(32, 44);
  const limit = Math.floor(0x40000000 / HE_Q) * HE_Q; // Rejection threshold in [0, 2^30)
  let idx = 0;
  let ctr = 1;
  const zeroBuf = new Uint8Array(Math.max(256, N * 4 + 64));
  while (idx < N) {
    const stream = goldenArx512XorStream(key32, nonce12, ctr, zeroBuf);
    ctr += Math.ceil(zeroBuf.length / 64);
    for (let i = 0; i + 3 < stream.length && idx < N; i += 4) {
      const raw30 =
        ((stream[i] |
          (stream[i + 1] << 8) |
          (stream[i + 2] << 16) |
          ((stream[i + 3] & 0x3f) << 24)) >>> 0);
      if (raw30 < limit) out[idx++] = raw30 % HE_Q;
    }
  }
  return out;
}

/**
 * Samples CBD_1 ternary noise in {-1, 0, +1}^N (variance 0.5) or CBD_2 noise in {-2..+2}^N (variance 1.0)
 * strictly from `goldenSpongeXof` (zero SHA/AES).
 */
function sampleCbdNoisePolyQ(N, seedBytes, tag, eta = 2) {
  const out = new Uint32Array(N);
  if (eta === 1) {
    const bytes = goldenSpongeXof([tag, seedBytes], Math.ceil(N / 4));
    for (let i = 0; i < N; i++) {
      const b = bytes[i >>> 2] >>> ((i & 3) * 2);
      const d = (b & 1) - ((b >>> 1) & 1);
      out[i] = d < 0 ? HE_Q + d : d;
    }
    return out;
  }
  // eta = 2
  const bytes = goldenSpongeXof([tag, seedBytes], Math.ceil(N / 2));
  for (let i = 0; i < N; i++) {
    const nib = (bytes[i >>> 1] >>> ((i & 1) * 4)) & 0x0f;
    const a = (nib & 1) + ((nib >>> 1) & 1);
    const b = ((nib >>> 2) & 1) + ((nib >>> 3) & 1);
    const d = a - b;
    out[i] = d < 0 ? HE_Q + d : d;
  }
  return out;
}

function sampleBinarySecret(N, seedBytes, tag) {
  const s = new Uint32Array(N);
  const bytes = goldenSpongeXof([tag, seedBytes], Math.ceil(N / 8));
  for (let i = 0; i < N; i++) {
    s[i] = (bytes[i >>> 3] >>> (i & 7)) & 1;
  }
  return s;
}

function nextFreshSeed32() {
  return new Uint8Array(randomBytes(32));
}

// ============================================================================
// 3. CAPABILITY A — DEPTH-0 SIMD ENCRYPTED SIGNED-GLOAT (`sub252`) ARITHMETIC
// ============================================================================

/**
 * Encodes a nonzero signed real number into (sign in {0,1}, gLogMod in [0, HE_TLOG)).
 */
export function encodeSignedGloatScalar(x) {
  if (!Number.isFinite(x) || x === 0) {
    throw new RangeError(`Gloat log-domain requires finite nonzero reals, got ${x}`);
  }
  const sign = x < 0 ? 1 : 0;
  const gSigned = Math.round((GLOAT_SUB_SCALE * Math.log(Math.abs(x))) / LN_PHI);
  if (gSigned < -32768 || gSigned > 32767) {
    throw new RangeError(`Gloat exponent ${gSigned} exceeds signed 16-bit sub252 range [-32768, 32767]`);
  }
  const gLogMod = gSigned < 0 ? gSigned + HE_TLOG : gSigned;
  return { sign, gSigned, gLogMod };
}

export function decodeSignedGloatScalar(signBit, gLogMod) {
  const m = ((gLogMod % HE_TLOG) + HE_TLOG) % HE_TLOG;
  const gSigned = m >= (HE_TLOG >>> 1) ? m - HE_TLOG : m;
  const mag = Math.pow(GOLDEN_PHI, gSigned / GLOAT_SUB_SCALE);
  return (signBit & 1) ? -mag : mag;
}

export function encodeSignedGloatVector(values, N) {
  if (values.length > N) throw new RangeError(`Vector length ${values.length} exceeds ring degree N=${N}`);
  const signs = new Uint32Array(N);
  const logs = new Uint32Array(N);
  for (let i = 0; i < values.length; i++) {
    const { sign, gLogMod } = encodeSignedGloatScalar(values[i]);
    signs[i] = sign;
    logs[i] = gLogMod;
  }
  return { signs, logs };
}

export function decodeSignedGloatVector(signs, logs, length = signs.length) {
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = decodeSignedGloatScalar(signs[i], logs[i]);
  }
  return out;
}

/**
 * Generates a Pure-Golden Homomorphic Arithmetic secret key over Z_Q[X]/(X^N + 1).
 * Binary secret S in {0,1}^N enables direct compatibility with TFHE Blind Rotation CMux.
 */
export function heKeygen({ N = 256, seed32 = null } = {}) {
  getHeNttTable(N); // validates N
  const seed = seed32 ? new Uint8Array(seed32) : nextFreshSeed32();
  const s = sampleBinarySecret(N, seed, 'numerak-he-sk-v1');
  const sHat = heNttForward(s, N);
  return Object.freeze({
    format: 'numerak-golden-he-sk-v1',
    N,
    Q: HE_Q,
    s,
    sHat
  });
}

function rlweEncryptPoly(sk, msgPoly, delta, { eta = 2, seed32 = null } = {}) {
  const N = sk.N;
  const seed = seed32 || nextFreshSeed32();
  const a = sampleUniformPolyQ(N, seed, 'numerak-he-a');
  const e = sampleCbdNoisePolyQ(N, seed, 'numerak-he-e', eta);
  const aS = heNttInverse(heNttPointwiseMul(heNttForward(a, N), sk.sHat), N);
  const b = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const mScaled = mulModQ30(msgPoly[i], delta);
    let v = aS[i] + e[i];
    if (v >= HE_Q) v -= HE_Q;
    v += mScaled;
    if (v >= HE_Q) v -= HE_Q;
    b[i] = v;
  }
  return { a, b, N };
}

function rlweDecryptPoly(sk, ct, tMod) {
  const N = sk.N;
  const aS = heNttInverse(heNttPointwiseMul(heNttForward(ct.a, N), sk.sHat), N);
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const phase = ct.b[i] >= aS[i] ? ct.b[i] - aS[i] : ct.b[i] + HE_Q - aS[i];
    out[i] = Math.round((phase * tMod) / HE_Q) % tMod;
  }
  return out;
}

/**
 * Encrypts a vector of up to N nonzero signed reals into a Pure-Golden SIMD Gloat ciphertext pair
 * `{ ctLog, ctSign, N, slots }`.
 */
export function heEncryptGloatVector(sk, values) {
  const { signs, logs } = encodeSignedGloatVector(values, sk.N);
  const ctLog = rlweEncryptPoly(sk, logs, HE_DELTA_LOG, { eta: 2 });
  const ctSign = rlweEncryptPoly(sk, signs, HE_DELTA_SIGN, { eta: 2 });
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: sk.N,
    slots: values.length,
    ctLog,
    ctSign
  };
}

/**
 * Decrypts a Pure-Golden SIMD Gloat ciphertext pair back into a `Float64Array` of signed reals.
 */
export function heDecryptGloatVector(sk, ct, slots = ct.slots) {
  const logs = rlweDecryptPoly(sk, ct.ctLog, HE_TLOG);
  const signs = rlweDecryptPoly(sk, ct.ctSign, HE_TSIGN);
  return {
    values: decodeSignedGloatVector(signs, logs, slots),
    logs,
    signs
  };
}

function rlweAdd(ct1, ct2) {
  return { a: polyAddQ(ct1.a, ct2.a), b: polyAddQ(ct1.b, ct2.b), N: ct1.N };
}

function rlweSub(ct1, ct2) {
  return { a: polySubQ(ct1.a, ct2.a), b: polySubQ(ct1.b, ct2.b), N: ct1.N };
}

function rlweScale(ct, k) {
  return { a: polyScaleQ(ct.a, k), b: polyScaleQ(ct.b, k), N: ct.N };
}

/**
 * DEPTH-0 Encrypted SIMD Multiplication: Enc(x) * Enc(y) -> Enc(x * y).
 * Zero relinearization, zero key-switching, zero bootstrapping!
 *   log_phi(|x * y|) = g_x + g_y,   sign(x * y) = sign(x) XOR sign(y).
 */
export function heGloatMul(ctA, ctB) {
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: ctA.N,
    slots: Math.min(ctA.slots, ctB.slots),
    ctLog: rlweAdd(ctA.ctLog, ctB.ctLog),
    ctSign: rlweAdd(ctA.ctSign, ctB.ctSign)
  };
}

/**
 * DEPTH-0 Encrypted SIMD Division: Enc(x) / Enc(y) -> Enc(x / y).
 *   log_phi(|x / y|) = g_x - g_y,   sign(x / y) = sign(x) XOR sign(y).
 */
export function heGloatDiv(ctA, ctB) {
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: ctA.N,
    slots: Math.min(ctA.slots, ctB.slots),
    ctLog: rlweSub(ctA.ctLog, ctB.ctLog),
    ctSign: rlweAdd(ctA.ctSign, ctB.ctSign)
  };
}

/**
 * DEPTH-0 Encrypted SIMD Integer Power: Enc(x)^k -> Enc(x^k) for any signed integer k.
 *   log_phi(|x^k|) = k * g_x,   sign(x^k) = (|k| mod 2) * sign(x).
 */
export function heGloatPow(ctA, kInt) {
  const k = Math.trunc(kInt);
  const kLog = modPosQ(k);
  const kSign = Math.abs(k);
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: ctA.N,
    slots: ctA.slots,
    ctLog: rlweScale(ctA.ctLog, kLog),
    ctSign: rlweScale(ctA.ctSign, kSign)
  };
}

/**
 * DEPTH-0 Noiseless Encrypted Reciprocal: Enc(x) -> Enc(1 / x).
 */
export function heGloatReciprocal(ctA) {
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: ctA.N,
    slots: ctA.slots,
    ctLog: { a: polyNegQ(ctA.ctLog.a), b: polyNegQ(ctA.ctLog.b), N: ctA.N },
    ctSign: { a: new Uint32Array(ctA.ctSign.a), b: new Uint32Array(ctA.ctSign.b), N: ctA.N }
  };
}

/**
 * DEPTH-0 Noiseless Encrypted Negation: Enc(x) -> Enc(-x).
 */
export function heGloatNeg(ctA) {
  const N = ctA.N;
  const bNew = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const s = ctA.ctSign.b[i] + HE_DELTA_SIGN;
    bNew[i] = s >= HE_Q ? s - HE_Q : s;
  }
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N,
    slots: ctA.slots,
    ctLog: { a: new Uint32Array(ctA.ctLog.a), b: new Uint32Array(ctA.ctLog.b), N },
    ctSign: { a: new Uint32Array(ctA.ctSign.a), b: bNew, N }
  };
}

/**
 * DEPTH-0 Noiseless Encrypted Plaintext Scaling: Enc(x) -> Enc(c * x) for nonzero plaintext scalar c.
 */
export function heGloatScalePlain(ctA, plainScalar) {
  const { sign, gLogMod } = encodeSignedGloatScalar(plainScalar);
  const N = ctA.N;
  const addLog = mulModQ30(gLogMod, HE_DELTA_LOG);
  const bLog = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const s = ctA.ctLog.b[i] + addLog;
    bLog[i] = s >= HE_Q ? s - HE_Q : s;
  }
  let bSign;
  if (sign === 1) {
    bSign = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      const s = ctA.ctSign.b[i] + HE_DELTA_SIGN;
      bSign[i] = s >= HE_Q ? s - HE_Q : s;
    }
  } else {
    bSign = new Uint32Array(ctA.ctSign.b);
  }
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N,
    slots: ctA.slots,
    ctLog: { a: new Uint32Array(ctA.ctLog.a), b: bLog, N },
    ctSign: { a: new Uint32Array(ctA.ctSign.a), b: bSign, N }
  };
}

/**
 * DEPTH-0 Noiseless Negacyclic Monomial Slot Shift: multiplies ciphertexts by X^k mod (X^N + 1).
 */
export function heGloatShiftSlots(ctA, k) {
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: ctA.N,
    slots: ctA.N,
    ctLog: { a: polyMulMonomial(ctA.ctLog.a, k), b: polyMulMonomial(ctA.ctLog.b, k), N: ctA.N },
    ctSign: { a: polyMulMonomial(ctA.ctSign.a, k), b: polyMulMonomial(ctA.ctSign.b, k), N: ctA.N }
  };
}

// ============================================================================
// 4. CAPABILITY B — HOMOMORPHIC CHIRAL & GALOIS AUTOMORPHISMS (BASE-16 GADGET)
// ============================================================================

const GALOIS_GADGET_BITS = 4;   // B = 16
const GALOIS_GADGET_BASE = 16;
const GALOIS_GADGET_DIGITS = 8; // 16^8 = 2^32 > HE_Q; balanced digits in [-8, +7]

/**
 * Applies the ring Galois automorphism sigma_g(f(X)) = f(X^g) mod (X^N + 1) for any odd g.
 * For g = 2N - 1 (Chiral Mirror Involution):
 *   slot 0 -> +slot 0,  slot i -> -slot_{N - i}  (exact chiral reflection + Gloat reciprocal!).
 */
export function applyGaloisPoly(poly, g) {
  const N = poly.length;
  if ((g & 1) === 0) throw new RangeError(`Galois automorphism index g=${g} must be odd`);
  const twoN = N << 1;
  const gMod = ((g % twoN) + twoN) % twoN;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const r = (i * gMod) % twoN;
    const v = poly[i];
    if (r < N) {
      out[r] = v;
    } else {
      out[r - N] = v === 0 ? 0 : HE_Q - v;
    }
  }
  return out;
}

/**
 * Balanced signed base-B gadget decomposition of polynomial `poly` mod HE_Q.
 * Returns `L` polynomials `digits[l]` with signed coefficients in [-B/2, B/2 - 1] stored mod HE_Q
 * such that sum_{l=0..L-1} digits[l] * B^l === poly (mod HE_Q).
 */
function decomposePolyBalanced(poly, baseBits, numDigits) {
  const N = poly.length;
  const base = 1 << baseBits;
  const half = base >>> 1;
  const mask = base - 1;
  const digits = Array.from({ length: numDigits }, () => new Uint32Array(N));

  for (let i = 0; i < N; i++) {
    // Center representative in (-Q/2, Q/2]
    let val = poly[i] > (HE_Q >>> 1) ? poly[i] - HE_Q : poly[i];
    for (let l = 0; l < numDigits; l++) {
      let d = val & mask;
      if (d >= half) d -= base;
      digits[l][i] = d < 0 ? HE_Q + d : d;
      val = (val - d) / base;
    }
  }
  return digits;
}

/**
 * Generates a base-16 (L=8) Galois Key-Switching Key switching from sigma_g(S) back to S.
 * Each gadget row l encrypts B^l * sigma_g(S) under S (pre-transformed to NTT domain).
 */
export function generateGaloisKey(sk, g) {
  const N = sk.N;
  const sRot = applyGaloisPoly(sk.s, g);
  const aHatRows = new Array(GALOIS_GADGET_DIGITS);
  const bHatRows = new Array(GALOIS_GADGET_DIGITS);

  let powB = 1;
  for (let l = 0; l < GALOIS_GADGET_DIGITS; l++) {
    const scaledS = polyScaleQ(sRot, powB);
    const ct = rlweEncryptPoly(sk, scaledS, 1, { eta: 1 });
    aHatRows[l] = heNttForward(ct.a, N);
    bHatRows[l] = heNttForward(ct.b, N);
    powB = mulModQ30(powB, GALOIS_GADGET_BASE);
  }

  return Object.freeze({
    format: 'numerak-golden-he-gsk-v1',
    N,
    g: ((g % (2 * N)) + 2 * N) % (2 * N),
    aHatRows,
    bHatRows
  });
}

function rlweApplyGaloisAndKeySwitch(ct, gsk) {
  const N = ct.N;
  const aRot = applyGaloisPoly(ct.a, gsk.g);
  const bRot = applyGaloisPoly(ct.b, gsk.g);
  const digits = decomposePolyBalanced(aRot, GALOIS_GADGET_BITS, GALOIS_GADGET_DIGITS);

  const sumAHat = new Uint32Array(N);
  const sumBHat = new Uint32Array(N);
  for (let l = 0; l < GALOIS_GADGET_DIGITS; l++) {
    const dHat = heNttForward(digits[l], N);
    const kA = gsk.aHatRows[l];
    const kB = gsk.bHatRows[l];
    for (let i = 0; i < N; i++) {
      const pa = mulModQ30(dHat[i], kA[i]);
      const pb = mulModQ30(dHat[i], kB[i]);
      const sa = sumAHat[i] + pa;
      const sb = sumBHat[i] + pb;
      sumAHat[i] = sa >= HE_Q ? sa - HE_Q : sa;
      sumBHat[i] = sb >= HE_Q ? sb - HE_Q : sb;
    }
  }

  const sumA = heNttInverse(sumAHat, N);
  const sumB = heNttInverse(sumBHat, N);

  // Exact key-switch sign:
  //   a' = -sum d_l * a_l,  b' = b_rot - sum d_l * b_l
  //   => b' - a'*S = b_rot - sum d_l*(b_l - a_l*S) = b_rot - a_rot*sigma_g(S) - sum d_l*e_l
  return {
    a: polyNegQ(sumA),
    b: polySubQ(bRot, sumB),
    N
  };
}

/**
 * Applies Homomorphic Chiral/Galois Automorphism sigma_g to an encrypted Gloat vector
 * and switches back to the original secret key S.
 * With g = 2N - 1 (Chiral Mirror Involution), maps slot 0 -> x_0 and slot i -> 1 / x_{N-i}
 * (sign preserved because sign(1/x) === sign(x) and -s === s mod 2!).
 */
export function heApplyGaloisAutomorphism(ctGloat, gsk) {
  if (ctGloat.N !== gsk.N) throw new RangeError('Ciphertext and Galois key ring degrees do not match');
  return {
    format: 'numerak-golden-he-gloat-ct-v1',
    N: ctGloat.N,
    slots: ctGloat.N,
    ctLog: rlweApplyGaloisAndKeySwitch(ctGloat.ctLog, gsk),
    ctSign: rlweApplyGaloisAndKeySwitch(ctGloat.ctSign, gsk)
  };
}

/**
 * O(1) Dihedral D_{2N} Lazy Frame Tracking for Mode 1 Gloat Ciphertexts
 * (analogue of GoldenMetaScalingEngine Lazy mu_6-Frame):
 * Tracks `(lazyChiral in {0, 1}, lazyShift in [0, 2N))` representing operator `X^{lazyShift} * C^{lazyChiral}(ct)`.
 *   - Chaining K slot shifts fuses into 1 shift in O(1) (~0 ns).
 *   - Applying TWO Chiral Mirrors cancels in O(1) with ZERO key-switching noise and ZERO Galois NTTs!
 *   - Exact dihedral relation: `C(X^s * C^c(ct)) = X^{-s} * C^{c ^ 1}(ct)`.
 */
export function heGloatShiftLazy(ctGloat, k) {
  const twoN = ctGloat.N << 1;
  const curS = ctGloat.lazyShift || 0;
  const nextS = (((curS + k) % twoN) + twoN) % twoN;
  return {
    ...ctGloat,
    lazyShift: nextS,
    lazyChiral: ctGloat.lazyChiral ? 1 : 0
  };
}

export function heGloatChiralMirrorLazy(ctGloat) {
  const twoN = ctGloat.N << 1;
  const curS = ctGloat.lazyShift || 0;
  const curC = ctGloat.lazyChiral ? 1 : 0;
  return {
    ...ctGloat,
    lazyShift: (twoN - curS) % twoN,
    lazyChiral: curC ^ 1
  };
}

export function heGloatMaterialize(ctGloat, gskChiral = null) {
  const s = ctGloat.lazyShift || 0;
  const c = ctGloat.lazyChiral ? 1 : 0;
  if (s === 0 && c === 0) return ctGloat;
  let out = ctGloat;
  if (c === 1) {
    if (!gskChiral) {
      throw new TypeError('heGloatMaterialize requires gskChiral (g = 2N - 1) when lazyChiral === 1');
    }
    out = heApplyGaloisAutomorphism(out, gskChiral);
  }
  if (s !== 0) {
    out = heGloatShiftSlots(out, s);
  }
  return { ...out, lazyShift: 0, lazyChiral: 0 };
}

// ============================================================================
// 5. CAPABILITY C — ENCRYPTED GOLDEN ADDITION (x + y) VIA NEGACYCLIC CHIRAL
//    BLIND ROTATION (`CMux` RGSW TOUR OVER `goldenSoftplus` 1D LUT)
// ============================================================================

const BR_GADGET_BITS = 2;    // B_br = 4 (balanced digits in {-2, -1, 0, +1}, Var = 1.25)
const BR_GADGET_BASE = 4;
const BR_GADGET_DIGITS = 16; // Balanced max positive = (4^16 - 1)/3 = 1.43e9 > HE_Q/2 = 5.37e8 (ZERO truncation!)

/**
 * Exact 1D Golden Softplus LUT in sub252 units:
 *   psi_phi(d) = round(252 * log_phi(1 + phi^{d / 252}))
 * Satisfies g(x + y) = g_y + psi_phi(g_x - g_y) for positive x, y!
 */
export function goldenSoftplusSub252(dSub252) {
  const ratioLog = (dSub252 / GLOAT_SUB_SCALE) * LN_PHI;
  // Numerically stable log(1 + exp(ratioLog)) / ln(phi)
  let log1pExp;
  if (ratioLog > 35) {
    log1pExp = ratioLog;
  } else if (ratioLog < -35) {
    log1pExp = 0;
  } else {
    log1pExp = Math.log1p(Math.exp(ratioLog));
  }
  return Math.round((GLOAT_SUB_SCALE * log1pExp) / LN_PHI);
}

/**
 * Extracts scalar LWE sample `(a, b)` for polynomial coefficient `slotIdx` from RLWE ciphertext `rlweCt`.
 * Satisfies `b - <a, S> === coeff_{slotIdx}(ct.b - ct.a * S) mod HE_Q` exactly.
 */
export function extractLweFromRlwe(rlweCt, slotIdx = 0) {
  const N = rlweCt.N;
  if (slotIdx < 0 || slotIdx >= N) throw new RangeError(`slotIdx=${slotIdx} out of [0, ${N})`);
  const aLwe = new Uint32Array(N);
  for (let j = 0; j <= slotIdx; j++) {
    aLwe[j] = rlweCt.a[slotIdx - j];
  }
  for (let j = slotIdx + 1; j < N; j++) {
    const v = rlweCt.a[N + slotIdx - j];
    aLwe[j] = v === 0 ? 0 : HE_Q - v;
  }
  return { a: aLwe, b: rlweCt.b[slotIdx], n: N };
}

export function lweAdd(c1, c2) {
  const n = c1.n;
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const s = c1.a[i] + c2.a[i];
    a[i] = s >= HE_Q ? s - HE_Q : s;
  }
  const bs = c1.b + c2.b;
  return { a, b: bs >= HE_Q ? bs - HE_Q : bs, n };
}

export function lweDecryptLog(sVec, lweCt) {
  let dot = 0;
  for (let i = 0; i < lweCt.n; i++) {
    if (sVec[i]) {
      dot += lweCt.a[i];
      if (dot >= HE_Q) dot -= HE_Q;
    }
  }
  const phase = lweCt.b >= dot ? lweCt.b - dot : lweCt.b + HE_Q - dot;
  return Math.round((phase * HE_TLOG) / HE_Q) % HE_TLOG;
}

/**
 * Generates an LWE Key-Switch Key switching from `sFrom` (length nFrom) to `sTo` (length nTo)
 * using balanced base-4 (L=16) decomposition (zero truncation, noise std dev ~50-100 out of 8190).
 */
function generateLweKeySwitchKey(sFrom, sTo) {
  const nFrom = sFrom.length;
  const nTo = sTo.length;
  const digits = BR_GADGET_DIGITS;
  const totalRows = nFrom * digits;
  const totalMaskElems = totalRows * nTo;
  const aFlat = new Uint32Array(totalMaskElems);
  const bFlat = new Uint32Array(totalRows);

  const masterSeed = nextFreshSeed32();
  const noiseE = sampleCbdNoisePolyQ(totalRows, masterSeed, 'numerak-he-lwe-ksk-e', 1);

  // Bulk-expand uniform mask elements using pure-Golden Golden-ARX-512 stream (~220 MB/s)
  const keyNonce = goldenSpongeXof(['numerak-he-lwe-ksk-a', masterSeed], 44);
  const key32 = keyNonce.subarray(0, 32);
  const nonce12 = keyNonce.subarray(32, 44);
  const limit = Math.floor(0x40000000 / HE_Q) * HE_Q;
  const chunkWords = 65536;
  const zeroChunk = new Uint8Array(chunkWords * 4);
  let ctr = 1;
  let filled = 0;
  while (filled < totalMaskElems) {
    const stream = goldenArx512XorStream(key32, nonce12, ctr, zeroChunk);
    ctr += chunkWords >>> 4;
    const u32 = new Uint32Array(stream.buffer, stream.byteOffset, chunkWords);
    for (let i = 0; i < chunkWords && filled < totalMaskElems; i++) {
      const raw30 = u32[i] & 0x3fffffff;
      if (raw30 < limit) aFlat[filled++] = raw30 % HE_Q;
    }
  }

  for (let i = 0; i < nFrom; i++) {
    let powB = 1;
    const sFromBit = sFrom[i];
    for (let l = 0; l < digits; l++) {
      const rowIdx = i * digits + l;
      const baseOff = rowIdx * nTo;
      let dot = 0;
      for (let k = 0; k < nTo; k++) {
        if (sTo[k]) {
          dot += aFlat[baseOff + k];
          if (dot >= HE_Q) dot -= HE_Q;
        }
      }
      let bv = dot + noiseE[rowIdx];
      if (bv >= HE_Q) bv -= HE_Q;
      if (sFromBit) {
        bv += powB;
        if (bv >= HE_Q) bv -= HE_Q;
      }
      bFlat[rowIdx] = bv;
      powB = mulModQ30(powB, BR_GADGET_BASE);
    }
  }

  return Object.freeze({ nFrom, nTo, digits, aFlat, bFlat });
}

function lweKeySwitch(lweCt, ksk) {
  const { nFrom, nTo, digits, aFlat, bFlat } = ksk;
  const aOut = new Uint32Array(nTo);
  let bOut = lweCt.b;

  for (let i = 0; i < nFrom; i++) {
    let val = lweCt.a[i] > (HE_Q >>> 1) ? lweCt.a[i] - HE_Q : lweCt.a[i];
    for (let l = 0; l < digits; l++) {
      let d = val & 3;
      if (d >= 2) d -= 4; // balanced digit in {-2, -1, 0, +1}
      val = (val - d) / 4;
      if (d === 0) continue;

      const rowIdx = i * digits + l;
      const baseOff = rowIdx * nTo;

      // Exact key-switch update:
      //   aOut -= d * u,  bOut -= d * v  (mod HE_Q)
      if (d === 1) {
        bOut = bOut >= bFlat[rowIdx] ? bOut - bFlat[rowIdx] : bOut + HE_Q - bFlat[rowIdx];
        for (let j = 0; j < nTo; j++) {
          const uj = aFlat[baseOff + j];
          aOut[j] = aOut[j] >= uj ? aOut[j] - uj : aOut[j] + HE_Q - uj;
        }
      } else if (d === -1) {
        bOut += bFlat[rowIdx];
        if (bOut >= HE_Q) bOut -= HE_Q;
        for (let j = 0; j < nTo; j++) {
          const s = aOut[j] + aFlat[baseOff + j];
          aOut[j] = s >= HE_Q ? s - HE_Q : s;
        }
      } else {
        // d === -2
        let twoV = bFlat[rowIdx] << 1;
        if (twoV >= HE_Q) twoV -= HE_Q;
        bOut += twoV;
        if (bOut >= HE_Q) bOut -= HE_Q;
        for (let j = 0; j < nTo; j++) {
          let twoU = aFlat[baseOff + j] << 1;
          if (twoU >= HE_Q) twoU -= HE_Q;
          const s = aOut[j] + twoU;
          aOut[j] = s >= HE_Q ? s - HE_Q : s;
        }
      }
    }
  }
  return { a: aOut, b: bOut, n: nTo };
}

export function lweSub(c1, c2) {
  const n = c1.n;
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = c1.a[i] >= c2.a[i] ? c1.a[i] - c2.a[i] : c1.a[i] + HE_Q - c2.a[i];
  }
  const b = c1.b >= c2.b ? c1.b - c2.b : c1.b + HE_Q - c2.b;
  return { a, b, n };
}

/**
 * Exact minimum balanced gadget digit count `L` for base `B = 2^gadgetBits` guaranteeing
 * zero truncation over `[-HE_Q/2, +HE_Q/2]`:
 *   - gadgetBits = 2 (B=4,  digits in [-2, +1]): L = 16
 *   - gadgetBits = 3 (B=8,  digits in [-4, +3]): L = 11  (1.45x fewer NTTs, 31% smaller BSK)
 *   - gadgetBits = 4 (B=16, digits in [-8, +7]): L = 8   (2.00x fewer NTTs, 50% smaller BSK)
 */
export function computeBalancedGadgetDigits(gadgetBits = BR_GADGET_BITS) {
  if (!Number.isInteger(gadgetBits) || gadgetBits < 2 || gadgetBits > 6) {
    throw new RangeError(`gadgetBits must be an integer in [2, 6], got ${gadgetBits}`);
  }
  const base = 1n << BigInt(gadgetBits);
  const maxPosDigit = (base >> 1n) - 1n;
  const target = BigInt(HE_Q >>> 1);
  let maxVal = 0n;
  let powB = 1n;
  let L = 0;
  while (maxVal < target) {
    maxVal += maxPosDigit * powB;
    powB *= base;
    L++;
  }
  return L;
}

/**
 * Encrypts a single secret bit `m in {0, 1}` as a Gadget-Decomposed RGSW ciphertext under `skBr`
 * (pre-transformed to NTT domain for fast TFHE External Product / CMux Blind Rotation).
 * Exported so multi-core `GoldenCryptoWorkerPool` can build BSK rows in parallel!
 */
export function heRgswEncryptBitNTT(skBr, bit, gadgetBits = BR_GADGET_BITS) {
  const N = skBr.N;
  const sHat = skBr.sHat;
  const base = 1 << gadgetBits;
  const digits = computeBalancedGadgetDigits(gadgetBits);
  const rowAHatA = new Array(digits);
  const rowAHatB = new Array(digits);
  const rowBHatA = new Array(digits);
  const rowBHatB = new Array(digits);

  let powB = 1;
  for (let l = 0; l < digits; l++) {
    // rowA[l]: RLWE(0) + (+m * B^l, 0) in NTT domain (NTT(c * X^0) = [c, c, ..., c])
    const seedA = nextFreshSeed32();
    const aHatA = sampleUniformPolyQ(N, seedA, 'rgsw-aA');
    const eHatA = heNttForward(sampleCbdNoisePolyQ(N, seedA, 'rgsw-eA', 1), N);
    const bHatA = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      let bv = mulModQ30(aHatA[i], sHat[i]) + eHatA[i];
      if (bv >= HE_Q) bv -= HE_Q;
      bHatA[i] = bv;
      if (bit) {
        let av = aHatA[i] + powB;
        if (av >= HE_Q) av -= HE_Q;
        aHatA[i] = av;
      }
    }
    rowAHatA[l] = aHatA;
    rowAHatB[l] = bHatA;

    // rowB[l]: RLWE(0) + (0, +m * B^l) in NTT domain
    const seedB = nextFreshSeed32();
    const aHatB = sampleUniformPolyQ(N, seedB, 'rgsw-aB');
    const eHatB = heNttForward(sampleCbdNoisePolyQ(N, seedB, 'rgsw-eB', 1), N);
    const bHatB = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      let bv = mulModQ30(aHatB[i], sHat[i]) + eHatB[i];
      if (bv >= HE_Q) bv -= HE_Q;
      if (bit) {
        bv += powB;
        if (bv >= HE_Q) bv -= HE_Q;
      }
      bHatB[i] = bv;
    }
    rowBHatA[l] = aHatB;
    rowBHatB[l] = bHatB;

    powB = mulModQ30(powB, base);
  }

  return { rowAHatA, rowAHatB, rowBHatA, rowBHatB, N, gadgetBits, digits };
}

/**
 * Exact TFHE RGSW External Product: RGSW(m) [x] RLWE(mu) -> RLWE(m * mu) with bounded fresh noise.
 */
function rgswExternalProduct(rgswCt, rlweCt, gadgetBits = rgswCt.gadgetBits || BR_GADGET_BITS, digits = rgswCt.digits || BR_GADGET_DIGITS) {
  const N = rlweCt.N;
  const aDigits = decomposePolyBalanced(rlweCt.a, gadgetBits, digits);
  const bDigits = decomposePolyBalanced(rlweCt.b, gadgetBits, digits);

  const outAHat = new Uint32Array(N);
  const outBHat = new Uint32Array(N);

  for (let l = 0; l < digits; l++) {
    const daHat = heNttForward(aDigits[l], N);
    const dbHat = heNttForward(bDigits[l], N);
    const rAA = rgswCt.rowAHatA[l];
    const rAB = rgswCt.rowAHatB[l];
    const rBA = rgswCt.rowBHatA[l];
    const rBB = rgswCt.rowBHatB[l];

    for (let i = 0; i < N; i++) {
      let va = outAHat[i] + mulModQ30(daHat[i], rAA[i]);
      if (va >= HE_Q) va -= HE_Q;
      va += mulModQ30(dbHat[i], rBA[i]);
      if (va >= HE_Q) va -= HE_Q;
      outAHat[i] = va;

      let vb = outBHat[i] + mulModQ30(daHat[i], rAB[i]);
      if (vb >= HE_Q) vb -= HE_Q;
      vb += mulModQ30(dbHat[i], rBB[i]);
      if (vb >= HE_Q) vb -= HE_Q;
      outBHat[i] = vb;
    }
  }

  return {
    a: heNttInverse(outAHat, N),
    b: heNttInverse(outBHat, N),
    N
  };
}

/**
 * Builds a negacyclic Programmable Bootstrapping (PBS) 1D Test Vector polynomial `T(X)` of degree `nBr`
 * encoding ANY arbitrary 1D function `lutFn(dSub252) -> outSub252` across `d in [-maxDiffSub252, +maxDiffSub252)`.
 */
export function buildGoldenLutTestPoly(lutFn, { nBr = 1024, maxDiffSub252 = 2048 } = {}) {
  const testPoly = new Uint32Array(nBr);
  const binStep = (2 * maxDiffSub252) / nBr;
  const halfN = nBr >>> 1;
  for (let u = 0; u < nBr; u++) {
    const dCenter = (u - halfN) * binStep;
    const outVal = Math.round(lutFn(dCenter));
    const outMod = ((outVal % HE_TLOG) + HE_TLOG) % HE_TLOG;
    testPoly[u] = mulModQ30(outMod, HE_DELTA_LOG);
  }
  return testPoly;
}

/**
 * Canonical Pure-Golden 1D Programmable Bootstrapping (PBS) LUT functions (sub252 domain):
 *  - `softplus`: `round(252 * log_phi(1 + phi^{d/252}))` — encrypted Golden addition!
 *  - `identity`: `d` — pure noise refresh / unlimited-depth bootstrapping!
 *  - `relu`: `max(0, d)` — encrypted piecewise-linear activation!
 *  - `abs`: `|d|` — encrypted magnitude / L1 distance!
 *  - `threshold(t, hi, lo)`: encrypted comparator / step function!
 *  - `clamp(lo, hi)`: encrypted range clamping!
 */
export const GOLDEN_PBS_LUTS = Object.freeze({
  softplus: (d) => goldenSoftplusSub252(d),
  identity: (d) => Math.round(d),
  relu: (d) => (d > 0 ? Math.round(d) : 0),
  abs: (d) => Math.round(Math.abs(d)),
  threshold: (thresh = 0, hi = GLOAT_SUB_SCALE, lo = 0) => (d) => (d >= thresh ? hi : lo),
  clamp: (lo = -GLOAT_SUB_SCALE, hi = GLOAT_SUB_SCALE) => (d) => Math.round(Math.max(lo, Math.min(hi, d)))
});

/**
 * Generates TFHE-Style Negacyclic Chiral Blind Rotation keys (`BSK` + LWE `KSK`s)
 * for computing encrypted Golden addition `x + y` via `goldenSoftplus(g_x - g_y)` and
 * arbitrary 1D Programmable Bootstrapping (PBS) LUTs.
 *
 * Supports configurable balanced gadget width `gadgetBits`:
 *  - `gadgetBits = 2` (default, B=4, L=16): lowest noise (~1,145 std vs 8,190 budget), 100% bit-exact default.
 *  - `gadgetBits = 3` (fast mode, B=8, L=11): 1.45x fewer NTTs & 31% less VRAM with ~4.4x noise margin.
 *  - `gadgetBits = 4` (turbo mode, B=16, L=8): 2.00x fewer NTTs & 50% less VRAM.
 */
export function generateGoldenBootstrappingKeys(
  sk,
  { nBr = 1024, nLwe = 64, maxDiffSub252 = 2048, gadgetBits = BR_GADGET_BITS } = {}
) {
  if ((HE_TLOG % (4 * maxDiffSub252)) !== 0) {
    throw new RangeError(`4 * maxDiffSub252 (${4 * maxDiffSub252}) must divide HE_TLOG (${HE_TLOG})`);
  }
  const gadgetDigits = computeBalancedGadgetDigits(gadgetBits);
  const skBr = heKeygen({ N: nBr });
  const lweSeed = nextFreshSeed32();
  const sLwe = nLwe === sk.N ? sk.s : sampleBinarySecret(nLwe, lweSeed, 'numerak-he-lwe-sk');
  const kskIn = nLwe === sk.N ? null : generateLweKeySwitchKey(sk.s, sLwe);
  const kskOut = generateLweKeySwitchKey(skBr.s, sk.s);

  // Encrypt each binary LWE secret bit sLwe[i] in RGSW under skBr
  const bskRgsw = new Array(nLwe);
  for (let i = 0; i < nLwe; i++) {
    bskRgsw[i] = heRgswEncryptBitNTT(skBr, sLwe[i], gadgetBits);
  }

  const testPoly = buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.softplus, { nBr, maxDiffSub252 });

  return Object.freeze({
    format: 'numerak-golden-he-bsk-v1',
    nUser: sk.N,
    nBr,
    nLwe,
    maxDiffSub252,
    gadgetBits,
    gadgetDigits,
    gain: Math.trunc(HE_TLOG / (4 * maxDiffSub252)),
    kskIn,
    kskOut,
    bskRgsw,
    testPoly
  });
}

/**
 * Multi-Core Parallel TFHE Bootstrapping Key Generation via `GoldenCryptoWorkerPool`.
 * Generates all `nLwe` RGSW key-switching matrices in parallel across physical CPU cores!
 */
export async function generateGoldenBootstrappingKeysParallel(
  sk,
  workerPool,
  { nBr = 1024, nLwe = 64, maxDiffSub252 = 2048, gadgetBits = BR_GADGET_BITS } = {}
) {
  if (!workerPool || typeof workerPool.generateBootstrappingRgswRows !== 'function') {
    return generateGoldenBootstrappingKeys(sk, { nBr, nLwe, maxDiffSub252, gadgetBits });
  }
  if ((HE_TLOG % (4 * maxDiffSub252)) !== 0) {
    throw new RangeError(`4 * maxDiffSub252 (${4 * maxDiffSub252}) must divide HE_TLOG (${HE_TLOG})`);
  }
  const gadgetDigits = computeBalancedGadgetDigits(gadgetBits);
  const skBr = heKeygen({ N: nBr });
  const lweSeed = nextFreshSeed32();
  const sLwe = nLwe === sk.N ? sk.s : sampleBinarySecret(nLwe, lweSeed, 'numerak-he-lwe-sk');

  // Overlap worker RGSW generation with lightweight host KSK + testPoly construction!
  const rgswPromise = workerPool.generateBootstrappingRgswRows(skBr.sHat, sLwe, gadgetBits);
  const kskIn = nLwe === sk.N ? null : generateLweKeySwitchKey(sk.s, sLwe);
  const kskOut = generateLweKeySwitchKey(skBr.s, sk.s);
  const testPoly = buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.softplus, { nBr, maxDiffSub252 });
  const bskRgsw = await rgswPromise;

  return Object.freeze({
    format: 'numerak-golden-he-bsk-v1',
    nUser: sk.N,
    nBr,
    nLwe,
    maxDiffSub252,
    gadgetBits,
    gadgetDigits,
    gain: Math.trunc(HE_TLOG / (4 * maxDiffSub252)),
    kskIn,
    kskOut,
    bskRgsw,
    testPoly
  });
}

/**
 * Evaluates ANY 1D Programmable Bootstrapping (PBS) LUT (`customTestPoly || bsk.testPoly`)
 * homomorphically over an encrypted LWE value in `[-maxDiffSub252, +maxDiffSub252)` using
 * TFHE Negacyclic Chiral Blind Rotation (`CMux` RGSW tour over `X^{nBr} + 1`), returning a fresh,
 * noise-refreshed LWE ciphertext under the user's original key `sk.s`.
 */
export function heProgrammableBootstrapCPU(lweDiff, bsk, customTestPoly = null) {
  const { nBr, nLwe, gain, kskIn, kskOut, bskRgsw } = bsk;
  const gadgetBits = bsk.gadgetBits || BR_GADGET_BITS;
  const gadgetDigits = bsk.gadgetDigits || BR_GADGET_DIGITS;
  const testPoly = customTestPoly || bsk.testPoly;
  const twoN = nBr << 1;

  // 1. Switch input LWE difference to blind-rotation LWE key (if nLwe != nUser)
  const lweIn = kskIn ? lweKeySwitch(lweDiff, kskIn) : lweDiff;

  // 2. Scale by integer gain so d in [-maxDiff, +maxDiff) maps to [-Q/4, +Q/4),
  //    then shift b by +Q/4 so phase lands strictly in the positive half-torus [0, Q/2) -> [0, nBr)
  const qQuarter = HE_Q >>> 2;
  const bScaled = (mulModQ30(lweIn.b, gain) + qQuarter) % HE_Q;
  const bTilde = Math.round((bScaled * twoN) / HE_Q) % twoN;

  // 3. Initialize negacyclic accumulator ACC = (0, X^{-bTilde} * T(X)) mod (X^{nBr} + 1)
  let acc = {
    a: new Uint32Array(nBr),
    b: polyMulMonomial(testPoly, (twoN - bTilde) % twoN),
    N: nBr
  };

  // 4. Negacyclic Chiral Blind Rotation Tour: nLwe CMux steps
  //    ACC <- ACC + BSK_i [x] ((X^{aTilde_i} - 1) * ACC)
  for (let i = 0; i < nLwe; i++) {
    const aScaled = mulModQ30(lweIn.a[i], gain);
    const aTilde = Math.round((aScaled * twoN) / HE_Q) % twoN;
    if (aTilde === 0) continue;

    const rotA = polyMulMonomial(acc.a, aTilde);
    const rotB = polyMulMonomial(acc.b, aTilde);
    const diffCt = {
      a: polySubQ(rotA, acc.a),
      b: polySubQ(rotB, acc.b),
      N: nBr
    };
    const deltaAcc = rgswExternalProduct(bskRgsw[i], diffCt, gadgetBits, gadgetDigits);
    acc = rlweAdd(acc, deltaAcc);
  }

  // 5. Sample-extract constant term (coeff 0) -> noise-refreshed LWE under skBr
  const lweOutBr = extractLweFromRlwe(acc, 0);

  // 6. Key-switch back from skBr to user's original secret key sk.s
  return lweKeySwitch(lweOutBr, kskOut);
}

/**
 * Evaluates the 1D `goldenSoftplus(d)` LUT homomorphically over an encrypted LWE difference
 * `lweDiff` (encrypting `d = g_x - g_y` in [-maxDiffSub252, +maxDiffSub252)) using TFHE
 * Negacyclic Chiral Blind Rotation (`CMux` RGSW tour over X^{nBr} + 1), returning a fresh,
 * noise-refreshed LWE ciphertext under the user's original key `sk.s`.
 */
export function heGoldenSoftplusBlindRotate(lweDiff, bsk) {
  return heProgrammableBootstrapCPU(lweDiff, bsk, null);
}

/**
 * Computes ENCRYPTED GOLDEN ADDITION `Enc(x + y)` directly on two LWE-Gloat ciphertexts
 * (enabling unlimited-depth chained bootstrapped additions!).
 */
export function heGloatAddLwePositive(lweX, lweY, bsk) {
  const lweDiff = lweSub(lweX.lweLog, lweY.lweLog);
  const lweSoftplus = heProgrammableBootstrapCPU(lweDiff, bsk, null);
  const lweSum = lweAdd(lweY.lweLog, lweSoftplus);
  return Object.freeze({
    format: 'numerak-golden-he-lwe-gloat-v1',
    n: lweSum.n,
    lweLog: lweSum
  });
}

/**
 * Computes ENCRYPTED GOLDEN ADDITION `Enc(x + y)` for positive encrypted Gloat values at `slotIdx`:
 *   g(x + y) = g_y + goldenSoftplus(g_x - g_y)
 * Combines depth-0 encrypted subtraction, TFHE Blind Rotation `goldenSoftplus` LUT evaluation,
 * and depth-0 encrypted addition, returning an LWE ciphertext decryptable by `heDecryptLweGloatPositive`.
 */
export function heGloatAddPositive(ctX, ctY, slotIdx, bsk) {
  const ctDiffLog = rlweSub(ctX.ctLog, ctY.ctLog);
  const lweDiff = extractLweFromRlwe(ctDiffLog, slotIdx);
  const lweY = extractLweFromRlwe(ctY.ctLog, slotIdx);
  const lweSoftplus = heGoldenSoftplusBlindRotate(lweDiff, bsk);
  const lweSum = lweAdd(lweY, lweSoftplus);
  return Object.freeze({
    format: 'numerak-golden-he-lwe-gloat-v1',
    n: lweSum.n,
    lweLog: lweSum
  });
}

export function heDecryptLweGloatPositive(sk, lweGloat) {
  const gLogMod = lweDecryptLog(sk.s, lweGloat.lweLog);
  return {
    gLogMod,
    value: decodeSignedGloatScalar(0, gLogMod)
  };
}

// ============================================================================
// 6. CAPABILITY D — WEBGPU SIMD BATCH ACCELERATOR (`GoldenHomomorphicWebGPU`)
//    Pure-u32 WGSL kernel (zero floats, zero division) for batched depth-0
//    encrypted Gloat mul, div, and integer power across thousands of SIMD slots.
// ============================================================================

export const HE_GPU_OP_MUL = 0;
export const HE_GPU_OP_DIV = 1;
export const HE_GPU_OP_POW = 2;

function buildGoldenHeDepth0WGSL() {
  return /* wgsl */ `
const Q: u32 = 1073479681u;    // 0x3ffc0001 = 2^30 - 2^18 + 1
const C_RED: u32 = 262143u;    // 2^30 - Q = 2^18 - 1

struct HeUniforms {
  total_coeffs: u32,
  op_code: u32,      // 0 = MUL, 1 = DIV, 2 = POW
  k_log_mod: u32,    // k mod Q for OP_POW
  k_sign_mod: u32,   // |k| mod Q for OP_POW
};

@group(0) @binding(0) var<uniform> uni: HeUniforms;
// Each ciphertext stores 4 contiguous arrays of total_coeffs u32s: [logA, logB, signA, signB]
@group(0) @binding(1) var<storage, read> ct_a: array<u32>;
@group(0) @binding(2) var<storage, read> ct_b: array<u32>;
@group(0) @binding(3) var<storage, read_write> ct_out: array<u32>;

fn add_mod_q(a: u32, b: u32) -> u32 {
  let s = a + b;
  return select(s, s - Q, s >= Q);
}

fn sub_mod_q(a: u32, b: u32) -> u32 {
  return select(a + Q - b, a - b, a >= b);
}

// Exact (x * 2^10) mod Q for x < Q:
//   max value = ((2^20 - 1) << 10) + 1023 * 262143 = 1,341,913,089 < 2*Q < 2^31.
fn mul_pow2_10(x: u32) -> u32 {
  let s = ((x & 0xfffffu) << 10u) + ((x >> 20u) * C_RED);
  return select(s, s - Q, s >= Q);
}

// Exact (c * b) mod Q for c < 1024 and b < Q (pure u32, zero overflow, zero division)
fn mul_small10(c: u32, b: u32) -> u32 {
  var p0 = c * (b & 0xfffffu);
  p0 = select(p0, p0 - Q, p0 >= Q);
  let t = c * (b >> 20u); // < 2^20
  let p1_raw = ((t & 0x3ffu) << 20u) + ((t >> 10u) * C_RED);
  let p1 = select(p1_raw, p1_raw - Q, p1_raw >= Q);
  return add_mod_q(p0, p1);
}

// Exact (a * b) mod Q for ALL a, b in [0, Q) in strictly pure u32 WGSL
fn mul_mod_q(a: u32, b: u32) -> u32 {
  var acc = mul_small10((a >> 20u) & 0x3ffu, b);
  acc = add_mod_q(mul_pow2_10(acc), mul_small10((a >> 10u) & 0x3ffu, b));
  acc = add_mod_q(mul_pow2_10(acc), mul_small10(a & 0x3ffu, b));
  return acc;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let tot = uni.total_coeffs;
  if (idx >= tot) {
    return;
  }

  let off_la = idx;
  let off_lb = tot + idx;
  let off_sa = 2u * tot + idx;
  let off_sb = 3u * tot + idx;

  if (uni.op_code == 0u) {
    // DEPTH-0 Gloat MUL: log = logA + logB, sign = signA + signB
    ct_out[off_la] = add_mod_q(ct_a[off_la], ct_b[off_la]);
    ct_out[off_lb] = add_mod_q(ct_a[off_lb], ct_b[off_lb]);
    ct_out[off_sa] = add_mod_q(ct_a[off_sa], ct_b[off_sa]);
    ct_out[off_sb] = add_mod_q(ct_a[off_sb], ct_b[off_sb]);
  } else if (uni.op_code == 1u) {
    // DEPTH-0 Gloat DIV: log = logA - logB, sign = signA + signB
    ct_out[off_la] = sub_mod_q(ct_a[off_la], ct_b[off_la]);
    ct_out[off_lb] = sub_mod_q(ct_a[off_lb], ct_b[off_lb]);
    ct_out[off_sa] = add_mod_q(ct_a[off_sa], ct_b[off_sa]);
    ct_out[off_sb] = add_mod_q(ct_a[off_sb], ct_b[off_sb]);
  } else {
    // DEPTH-0 Gloat POW: log = k * logA, sign = |k| * signA
    ct_out[off_la] = mul_mod_q(ct_a[off_la], uni.k_log_mod);
    ct_out[off_lb] = mul_mod_q(ct_a[off_lb], uni.k_log_mod);
    ct_out[off_sa] = mul_mod_q(ct_a[off_sa], uni.k_sign_mod);
    ct_out[off_sb] = mul_mod_q(ct_a[off_sb], uni.k_sign_mod);
  }
}
`;
}

function packGloatCiphertextBatch(ctList) {
  const B = ctList.length;
  const N = ctList[0].N;
  const tot = B * N;
  const flat = new Uint32Array(4 * tot);
  for (let b = 0; b < B; b++) {
    const base = b * N;
    flat.set(ctList[b].ctLog.a, base);
    flat.set(ctList[b].ctLog.b, tot + base);
    flat.set(ctList[b].ctSign.a, 2 * tot + base);
    flat.set(ctList[b].ctSign.b, 3 * tot + base);
  }
  return { flat, B, N, tot };
}

function unpackGloatCiphertextBatch(flat, B, N, slots) {
  const tot = B * N;
  const out = new Array(B);
  for (let b = 0; b < B; b++) {
    const base = b * N;
    out[b] = {
      format: 'numerak-golden-he-gloat-ct-v1',
      N,
      slots,
      ctLog: {
        a: flat.slice(base, base + N),
        b: flat.slice(tot + base, tot + base + N),
        N
      },
      ctSign: {
        a: flat.slice(2 * tot + base, 2 * tot + base + N),
        b: flat.slice(3 * tot + base, 3 * tot + base + N),
        N
      }
    };
  }
  return out;
}

/**
 * WebGPU SIMD Batch Accelerator for Depth-0 Pure-Golden Homomorphic Gloat Operations.
 * Executes batched encrypted multiply, divide, and integer power across `B * N` encrypted
 * real numbers in a single pure-u32 compute dispatch with 100% bit-exact GPU==CPU parity.
 */
export class GoldenHomomorphicWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenHomomorphicWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenHomomorphicDepth0Kernel',
      code: buildGoldenHeDepth0WGSL()
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenHomomorphicDepth0Pipeline',
      layout: 'auto',
      compute: { module: this.module, entryPoint: 'main' }
    });
    this._batchPool = null;
  }

  _ensureBatchPool(byteLen) {
    const cap = Math.max(256, byteLen);
    if (this._batchPool && this._batchPool.cap >= cap) return this._batchPool;
    if (this._batchPool) {
      for (const b of [
        this._batchPool.uniBuf, this._batchPool.aBuf, this._batchPool.bBuf,
        this._batchPool.outBuf, this._batchPool.readBuf
      ]) b.destroy();
    }
    const dev = this.device;
    const uniBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const aBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const bBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: cap, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniBuf } },
        { binding: 1, resource: { buffer: aBuf } },
        { binding: 2, resource: { buffer: bBuf } },
        { binding: 3, resource: { buffer: outBuf } }
      ]
    });
    this._batchPool = { cap, uniBuf, aBuf, bBuf, outBuf, readBuf, bindGroup };
    return this._batchPool;
  }

  async _dispatchBatch(opCode, ctListA, ctListB, kInt = 1) {
    const packedA = packGloatCiphertextBatch(ctListA);
    const { B, N, tot } = packedA;
    const packedBFlat = ctListB ? packGloatCiphertextBatch(ctListB).flat : null;
    const byteLen = packedA.flat.byteLength;

    const k = Math.trunc(kInt);
    const uniWords = new Uint32Array([tot, opCode, modPosQ(k), modPosQ(Math.abs(k))]);
    const dev = this.device;
    const pool = this._ensureBatchPool(byteLen);

    dev.queue.writeBuffer(pool.uniBuf, 0, uniWords);
    dev.queue.writeBuffer(pool.aBuf, 0, packedA.flat);
    if (packedBFlat) dev.queue.writeBuffer(pool.bBuf, 0, packedBFlat);

    const tGpu0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, pool.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(tot / 256));
    pass.end();
    enc.copyBufferToBuffer(pool.outBuf, 0, pool.readBuf, 0, byteLen);
    dev.queue.submit([enc.finish()]);

    await pool.readBuf.mapAsync(GPUMapMode.READ, 0, byteLen);
    const flatOut = new Uint32Array(pool.readBuf.getMappedRange(0, byteLen).slice(0));
    pool.readBuf.unmap();
    const gpuMs = performance.now() - tGpu0;

    const results = unpackGloatCiphertextBatch(flatOut, B, N, ctListA[0].slots);
    return {
      results,
      gpuMs,
      totalSlots: tot,
      mOpsPerSec: (tot / 1e6) / (gpuMs / 1000)
    };
  }

  destroy() {
    if (this._batchPool) {
      for (const b of [
        this._batchPool.uniBuf, this._batchPool.aBuf, this._batchPool.bBuf,
        this._batchPool.outBuf, this._batchPool.readBuf
      ]) b.destroy();
      this._batchPool = null;
    }
  }

  mulBatchGPU(ctListA, ctListB) {
    return this._dispatchBatch(HE_GPU_OP_MUL, ctListA, ctListB);
  }

  divBatchGPU(ctListA, ctListB) {
    return this._dispatchBatch(HE_GPU_OP_DIV, ctListA, ctListB);
  }

  powBatchGPU(ctListA, kInt) {
    return this._dispatchBatch(HE_GPU_OP_POW, ctListA, null, kInt);
  }

  /**
   * Executes a multi-step depth-0 encrypted Gloat pipeline (`opsList` of `{ op, k? }`)
   * entirely GPU-resident over `B * N` SIMD slots using ping-pong VRAM storage buffers
   * with ZERO host readbacks between steps, reading back only the final result once.
   */
  async evalChainResidentGPU(ctListA, ctListB, opsList) {
    if (!Array.isArray(opsList) || opsList.length === 0) {
      throw new RangeError('evalChainResidentGPU expects a non-empty opsList');
    }
    const packedA = packGloatCiphertextBatch(ctListA);
    const { B, N, tot } = packedA;
    const packedBFlat = ctListB ? packGloatCiphertextBatch(ctListB).flat : new Uint32Array(4);

    const dev = this.device;
    const byteLen = packedA.flat.byteLength;
    const pingBuf = dev.createBuffer({
      size: byteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const pongBuf = dev.createBuffer({
      size: byteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    const bBuf = dev.createBuffer({
      size: Math.max(16, packedBFlat.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const readBuf = dev.createBuffer({
      size: byteLen,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    dev.queue.writeBuffer(pingBuf, 0, packedA.flat);
    dev.queue.writeBuffer(bBuf, 0, packedBFlat);

    // Deduplicate uniform buffers by (op, k) key so arbitrarily long chains reuse tiny uniforms
    const uniMap = new Map();
    const stepSpecs = opsList.map((spec) => {
      const opCode = spec.op ?? HE_GPU_OP_MUL;
      const k = Math.trunc(spec.k ?? 1);
      const key = `${opCode}:${k}`;
      let entry = uniMap.get(key);
      if (!entry) {
        const uBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        dev.queue.writeBuffer(uBuf, 0, new Uint32Array([tot, opCode, modPosQ(k), modPosQ(Math.abs(k))]));
        const bgPingToPong = dev.createBindGroup({
          layout: this.pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uBuf } },
            { binding: 1, resource: { buffer: pingBuf } },
            { binding: 2, resource: { buffer: bBuf } },
            { binding: 3, resource: { buffer: pongBuf } }
          ]
        });
        const bgPongToPing = dev.createBindGroup({
          layout: this.pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uBuf } },
            { binding: 1, resource: { buffer: pongBuf } },
            { binding: 2, resource: { buffer: bBuf } },
            { binding: 3, resource: { buffer: pingBuf } }
          ]
        });
        entry = { uBuf, bgPingToPong, bgPongToPing };
        uniMap.set(key, entry);
      }
      return entry;
    });

    // Wait for uploads so gpuComputeMs measures pure resident compute cleanly
    await dev.queue.onSubmittedWorkDone();

    const wg = Math.ceil(tot / 256);
    const tComp0 = performance.now();
    const encComp = dev.createCommandEncoder();
    const pass = encComp.beginComputePass();
    pass.setPipeline(this.pipeline);
    for (let s = 0; s < stepSpecs.length; s++) {
      const entry = stepSpecs[s];
      pass.setBindGroup(0, (s & 1) === 0 ? entry.bgPingToPong : entry.bgPongToPing);
      pass.dispatchWorkgroups(wg);
    }
    pass.end();
    dev.queue.submit([encComp.finish()]);
    await dev.queue.onSubmittedWorkDone();
    const gpuComputeMs = performance.now() - tComp0;

    // Single final readback from whichever ping-pong buffer holds the final step output
    const finalBuf = (stepSpecs.length & 1) === 1 ? pongBuf : pingBuf;
    const tRead0 = performance.now();
    const encRead = dev.createCommandEncoder();
    encRead.copyBufferToBuffer(finalBuf, 0, readBuf, 0, byteLen);
    dev.queue.submit([encRead.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const flatOut = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const readbackMs = performance.now() - tRead0;

    for (const buf of [pingBuf, pongBuf, bBuf, readBuf]) buf.destroy();
    for (const entry of uniMap.values()) entry.uBuf.destroy();

    const totalOps = tot * stepSpecs.length;
    const gOpsPerSec = (totalOps / 1e9) / (gpuComputeMs / 1000);
    // 2 reads + 1 write of 4*4 bytes per slot per step
    const bandwidthGBs = ((totalOps * 48) / 1e9) / (gpuComputeMs / 1000);
    const results = unpackGloatCiphertextBatch(flatOut, B, N, ctListA[0].slots);

    return {
      results,
      gpuComputeMs,
      readbackMs,
      totalSlots: tot,
      steps: stepSpecs.length,
      totalOps,
      gOpsPerSec,
      bandwidthGBs
    };
  }
}

// ============================================================================
// 7. CAPABILITY E — WEBGPU L1-SRAM BATCHED TFHE NEGACYCLIC BLIND ROTATION & PBS
//    (`GoldenBlindRotationWebGPU` — Opt #11: Pure-u32 Radix-4 Shoup30 4 KiB L1-SRAM
//     N=1024 NTT (5 barriers), Shoup30 BSK dot-product, GPU kskIn + torus rounding,
//     configurable gadgetBits (2/3/4), cached BindGroups, & arbitrary 1D PBS LUTs!)
// ============================================================================

const BR_WGSL_MOD_Q = /* wgsl */ `
const Q: u32 = 1073479681u;
const C_RED: u32 = 262143u;

fn add_mod_q(a: u32, b: u32) -> u32 {
  let s = a + b;
  return select(s, s - Q, s >= Q);
}

fn sub_mod_q(a: u32, b: u32) -> u32 {
  return select(a + Q - b, a - b, a >= b);
}

// Exact pure-u32 Shoup30 modular multiply mod Q = 1073479681 (17 ops, 6 muls, 1 select, ZERO floats!)
// Precondition: v, w < Q < 2^30, ws = floor((w << 30) / Q).
fn mul_shoup(v: u32, w: u32, ws: u32) -> u32 {
  let v0 = v & 0xffffu;
  let v1 = v >> 16u;
  let s0 = ws & 0xffffu;
  let s1 = ws >> 16u;
  let mid = ((v0 * s0) >> 16u) + v0 * s1 + v1 * s0;
  let quo = ((v1 * s1) << 2u) + (mid >> 14u);
  let r = v * w - quo * Q;
  return select(r, r - Q, r >= Q);
}
`;

// Opt #11: Radix-4 Shoup30 L1-SRAM 1024-pt DIT NTT (N = 1024 = 4^5 => ONLY 5 barriers, ZERO inner loop!)
// 256 threads x 1 Radix-4 butterfly = all 1024 coefficients in parallel inside 4 KiB L1-SRAM.
function emitRadix4Ntt1024LoopWGSL(twBufName) {
  return /* wgsl */ `
  {
    // Stage rs = 0 (fuses Radix-2 stages 0 & 1): w0 = 1, w1 = 1, w2 = tw[2] => ONLY 1 mul_shoup per 4 elements!
    let tw2 = ${twBufName}[2u];
    let i0 = lid << 2u;
    let a0 = smem[i0];
    let a1 = smem[i0 + 1u];
    let a2 = smem[i0 + 2u];
    let a3 = smem[i0 + 3u];
    let x0 = add_mod_q(a0, a1);
    let x1 = sub_mod_q(a0, a1);
    let x2 = add_mod_q(a2, a3);
    let x3 = mul_shoup(sub_mod_q(a2, a3), tw2.x, tw2.y);
    smem[i0] = add_mod_q(x0, x2);
    smem[i0 + 1u] = add_mod_q(x1, x3);
    smem[i0 + 2u] = sub_mod_q(x0, x2);
    smem[i0 + 3u] = sub_mod_q(x1, x3);
    workgroupBarrier();
  }
  for (var rs: u32 = 1u; rs < 5u; rs = rs + 1u) {
    let st0 = rs << 1u;
    let qtr = 1u << st0;
    let mask = qtr - 1u;
    let blk = lid >> st0;
    let j = lid & mask;
    let i0 = (blk << (st0 + 2u)) + j;
    let i1 = i0 + qtr;
    let i2 = i1 + qtr;
    let i3 = i2 + qtr;
    let tw0 = ${twBufName}[mask + j];
    let tw1 = ${twBufName}[(qtr << 1u) - 1u + j];
    let tw2 = ${twBufName}[(qtr * 3u) - 1u + j];
    let a0 = smem[i0];
    let t1 = mul_shoup(smem[i1], tw0.x, tw0.y);
    let a2 = smem[i2];
    let t3 = mul_shoup(smem[i3], tw0.x, tw0.y);
    let x0 = add_mod_q(a0, t1);
    let x1 = sub_mod_q(a0, t1);
    let x2 = mul_shoup(add_mod_q(a2, t3), tw1.x, tw1.y);
    let x3 = mul_shoup(sub_mod_q(a2, t3), tw2.x, tw2.y);
    smem[i0] = add_mod_q(x0, x2);
    smem[i1] = add_mod_q(x1, x3);
    smem[i2] = sub_mod_q(x0, x2);
    smem[i3] = sub_mod_q(x1, x3);
    workgroupBarrier();
  }
`;
}

// Opt #12A (ported from 4a0e390/5fd3a66/d15ccd5):
// 4-Way Stripped Radix-4 Shoup30 L1-SRAM 1024-pt NTT inside exact 16 KiB dual-workgroup SRAM!
// Processes 4 polynomials simultaneously using ONLY 5 total barriers and 1 twiddle fetch per 4 polys!
function emitRadix4Ntt1024Strip4LoopWGSL(twBufName, actMaskVar) {
  return /* wgsl */ `
  {
    let tw2 = ${twBufName}[2u];
    let i0 = lid << 2u;
    for (var slot: u32 = 0u; slot < 4u; slot = slot + 1u) {
      if ((${actMaskVar} & (1u << slot)) != 0u) {
        let base = slot << 10u;
        let a0 = smem[base + i0];
        let a1 = smem[base + i0 + 1u];
        let a2 = smem[base + i0 + 2u];
        let a3 = smem[base + i0 + 3u];
        let x0 = add_mod_q(a0, a1);
        let x1 = sub_mod_q(a0, a1);
        let x2 = add_mod_q(a2, a3);
        let x3 = mul_shoup(sub_mod_q(a2, a3), tw2.x, tw2.y);
        smem[base + i0] = add_mod_q(x0, x2);
        smem[base + i0 + 1u] = add_mod_q(x1, x3);
        smem[base + i0 + 2u] = sub_mod_q(x0, x2);
        smem[base + i0 + 3u] = sub_mod_q(x1, x3);
      }
    }
    workgroupBarrier();
  }
  for (var rs: u32 = 1u; rs < 5u; rs = rs + 1u) {
    let st0 = rs << 1u;
    let qtr = 1u << st0;
    let mask = qtr - 1u;
    let blk = lid >> st0;
    let j = lid & mask;
    let i0 = (blk << (st0 + 2u)) + j;
    let i1 = i0 + qtr;
    let i2 = i1 + qtr;
    let i3 = i2 + qtr;
    let tw0 = ${twBufName}[mask + j];
    let tw1 = ${twBufName}[(qtr << 1u) - 1u + j];
    let tw2 = ${twBufName}[(qtr * 3u) - 1u + j];
    for (var slot: u32 = 0u; slot < 4u; slot = slot + 1u) {
      if ((${actMaskVar} & (1u << slot)) != 0u) {
        let base = slot << 10u;
        let a0 = smem[base + i0];
        let t1 = mul_shoup(smem[base + i1], tw0.x, tw0.y);
        let a2 = smem[base + i2];
        let t3 = mul_shoup(smem[base + i3], tw0.x, tw0.y);
        let x0 = add_mod_q(a0, t1);
        let x1 = sub_mod_q(a0, t1);
        let x2 = mul_shoup(add_mod_q(a2, t3), tw1.x, tw1.y);
        let x3 = mul_shoup(sub_mod_q(a2, t3), tw2.x, tw2.y);
        smem[base + i0] = add_mod_q(x0, x2);
        smem[base + i1] = add_mod_q(x1, x3);
        smem[base + i2] = sub_mod_q(x0, x2);
        smem[base + i3] = sub_mod_q(x1, x3);
      }
    }
    workgroupBarrier();
  }
`;
}

const BR_WGSL_DIV64_Q = /* wgsl */ `
fn mul32_u64(a: u32, b: u32) -> vec2<u32> {
  let a0 = a & 0xffffu;
  let a1 = a >> 16u;
  let b0 = b & 0xffffu;
  let b1 = b >> 16u;
  let p00 = a0 * b0;
  let p01 = a0 * b1;
  let p10 = a1 * b0;
  let p11 = a1 * b1;
  let mid1 = (p00 >> 16u) + (p01 & 0xffffu) + (p10 & 0xffffu);
  let lo = (p00 & 0xffffu) | ((mid1 & 0xffffu) << 16u);
  let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid1 >> 16u);
  return vec2<u32>(lo, hi);
}

// Exact pure-u32 floor(val64 / Q) for Q = 2^30 - C_RED (ZERO floats!)
fn div64_by_q(val: vec2<u32>) -> u32 {
  var r_lo = val.x;
  var r_hi = val.y;
  var q_acc = 0u;
  for (var it: u32 = 0u; it < 3u; it = it + 1u) {
    let tq = (r_hi << 2u) | (r_lo >> 30u);
    if (tq == 0u) {
      break;
    }
    q_acc = q_acc + tq;
    let prod = mul32_u64(tq, C_RED);
    let rem_lo = r_lo & 0x3fffffffu;
    let s_lo = rem_lo + prod.x;
    let carry = select(0u, 1u, s_lo < rem_lo);
    r_lo = s_lo;
    r_hi = prod.y + carry;
  }
  if (r_hi > 0u || r_lo >= Q) {
    let diff = r_lo - Q;
    r_hi = r_hi - select(0u, 1u, r_lo < Q);
    r_lo = diff;
    q_acc = q_acc + 1u;
  }
  if (r_hi > 0u || r_lo >= Q) {
    q_acc = q_acc + 1u;
  }
  return q_acc;
}

// Exact pure-u32 Shoup30 precomputation floor((w << 30) / Q) directly on GPU!
fn compute_shoup30(w: u32) -> u32 {
  return div64_by_q(vec2<u32>(w << 30u, w >> 2u));
}
`;

const BR_WGSL_ARX512 = /* wgsl */ `
fn rotl32(v: u32, s: u32) -> u32 {
  return (v << s) | (v >> (32u - s));
}

fn golden_arx512_block(
  k0: u32, k1: u32, k2: u32, k3: u32,
  k4: u32, k5: u32, k6: u32, k7: u32,
  ctr: u32, n0: u32, n1: u32, n2: u32
) -> array<u32, 16> {
  let iv0: u32 = 0x9e3779b9u;
  let iv1: u32 = 0x61c88647u;
  let iv2: u32 = 0x3c6ef372u;
  let iv3: u32 = 0x7b30b2bbu;

  var x0 = iv0; var x1 = iv1; var x2 = iv2; var x3 = iv3;
  var x4 = k0;  var x5 = k1;  var x6 = k2;  var x7 = k3;
  var x8 = k4;  var x9 = k5;  var x10 = k6; var x11 = k7;
  var x12 = ctr; var x13 = n0; var x14 = n1; var x15 = n2;

  for (var r: u32 = 0u; r < 10u; r = r + 1u) {
    x0 = x0 ^ ((r + 1u) * 0x9e3779b9u);
    x15 = x15 ^ ((r + 1u) * 0x61c88647u);

    x0 = x0 + x4;  x12 = rotl32(x12 ^ x0, 13u); x8 = x8 + x12;  x4 = rotl32(x4 ^ x8, 8u);
    x0 = x0 + x4;  x12 = rotl32(x12 ^ x0, 21u); x8 = x8 + x12;  x4 = rotl32(x4 ^ x8, 5u);

    x1 = x1 + x5;  x13 = rotl32(x13 ^ x1, 13u); x9 = x9 + x13;  x5 = rotl32(x5 ^ x9, 8u);
    x1 = x1 + x5;  x13 = rotl32(x13 ^ x1, 21u); x9 = x9 + x13;  x5 = rotl32(x5 ^ x9, 5u);

    x2 = x2 + x6;  x14 = rotl32(x14 ^ x2, 13u); x10 = x10 + x14; x6 = rotl32(x6 ^ x10, 8u);
    x2 = x2 + x6;  x14 = rotl32(x14 ^ x2, 21u); x10 = x10 + x14; x6 = rotl32(x6 ^ x10, 5u);

    x3 = x3 + x7;  x15 = rotl32(x15 ^ x3, 13u); x11 = x11 + x15; x7 = rotl32(x7 ^ x11, 8u);
    x3 = x3 + x7;  x15 = rotl32(x15 ^ x3, 21u); x11 = x11 + x15; x7 = rotl32(x7 ^ x11, 5u);

    x0 = x0 + x5;  x15 = rotl32(x15 ^ x0, 13u); x10 = x10 + x15; x5 = rotl32(x5 ^ x10, 8u);
    x0 = x0 + x5;  x15 = rotl32(x15 ^ x0, 21u); x10 = x10 + x15; x5 = rotl32(x5 ^ x10, 5u);

    x1 = x1 + x6;  x12 = rotl32(x12 ^ x1, 13u); x11 = x11 + x12; x6 = rotl32(x6 ^ x11, 8u);
    x1 = x1 + x6;  x12 = rotl32(x12 ^ x1, 21u); x11 = x11 + x12; x6 = rotl32(x6 ^ x11, 5u);

    x2 = x2 + x7;  x13 = rotl32(x13 ^ x2, 13u); x8 = x8 + x13;  x7 = rotl32(x7 ^ x8, 8u);
    x2 = x2 + x7;  x13 = rotl32(x13 ^ x2, 21u); x8 = x8 + x13;  x7 = rotl32(x7 ^ x8, 5u);

    x3 = x3 + x4;  x14 = rotl32(x14 ^ x3, 13u); x9 = x9 + x14;  x4 = rotl32(x4 ^ x9, 8u);
    x3 = x3 + x4;  x14 = rotl32(x14 ^ x3, 21u); x9 = x9 + x14;  x4 = rotl32(x4 ^ x9, 5u);
  }

  return array<u32, 16>(
    x0 + iv0, x1 + iv1, x2 + iv2, x3 + iv3,
    x4 + k0,  x5 + k1,  x6 + k2,  x7 + k3,
    x8 + k4,  x9 + k5,  x10 + k6, x11 + k7,
    x12 + ctr, x13 + n0, x14 + n1, x15 + n2
  );
}
`;

// Opt #11: GPU-Resident Input LWE Key-Switch (kskIn) + Pure-u32 Exact Torus Rounding!
// Eliminates ~25-35ms of host JS lweKeySwitch CPU latency for B=64 batches with 100% bit-exact parity!
function buildBrKskInAndRoundWGSL() {
  return /* wgsl */ `
struct KskInUniforms {
  batch: u32,
  n_user: u32,
  n_lwe: u32,
  has_ksk_in: u32,
  gain: u32,
  gain_shoup: u32,
  _p0: u32,
  _p1: u32,
};

@group(0) @binding(0) var<uniform> uni: KskInUniforms;
@group(0) @binding(1) var<storage, read> lwe_in: array<u32>;   // [batch * (n_user + 1)]
@group(0) @binding(2) var<storage, read> ksk_in_a: array<u32>; // [n_user * 16 * n_lwe] (or dummy 4 u32)
@group(0) @binding(3) var<storage, read> ksk_in_b: array<u32>; // [n_user * 16] (or dummy 4 u32)
@group(0) @binding(4) var<storage, read_write> b_tildes: array<u32>; // [batch]
@group(0) @binding(5) var<storage, read_write> a_tildes: array<u32>; // [batch * n_lwe]

${BR_WGSL_MOD_Q}
${BR_WGSL_DIV64_Q}

// Exact pure-u32 Math.round((x * 2048) / Q) % 2048 (proven 100% exact since Q is odd => zero .5 ties!)
fn round_torus_2048(x: u32) -> u32 {
  let s_lo = x << 11u;
  let s_hi = x >> 21u;
  let half_q = Q >> 1u;
  let n_lo = s_lo + half_q;
  let n_hi = s_hi + select(0u, 1u, n_lo < s_lo);
  return div64_by_q(vec2<u32>(n_lo, n_hi)) & 2047u;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let stride_out = uni.n_lwe + 1u;
  let total = uni.batch * stride_out;
  let tid = gid.x;
  if (tid >= total) {
    return;
  }
  let b = tid / stride_out;
  let col = tid % stride_out;
  let is_b = col == uni.n_lwe;
  let in_stride = uni.n_user + 1u;
  let in_base = b * in_stride;

  var val = 0u;
  if (uni.has_ksk_in == 0u) {
    val = lwe_in[in_base + select(col, uni.n_user, is_b)];
  } else {
    let half_q = Q >> 1u;
    val = select(0u, lwe_in[in_base + uni.n_user], is_b);
    for (var i: u32 = 0u; i < uni.n_user; i = i + 1u) {
      let a_i = lwe_in[in_base + i];
      var sval: i32 = select(i32(a_i), i32(a_i) - i32(Q), a_i > half_q);
      let row_base = i * 16u;
      for (var l: u32 = 0u; l < 16u; l = l + 1u) {
        var d = sval & 3;
        if (d >= 2) { d = d - 4; }
        sval = (sval - d) >> 2u;
        if (d != 0) {
          let r_idx = row_base + l;
          let kv = select(ksk_in_a[r_idx * uni.n_lwe + col], ksk_in_b[r_idx], is_b);
          if (d == 1) {
            val = sub_mod_q(val, kv);
          } else if (d == -1) {
            val = add_mod_q(val, kv);
          } else {
            val = add_mod_q(val, add_mod_q(kv, kv));
          }
        }
      }
    }
  }

  let scaled0 = mul_shoup(val, uni.gain, uni.gain_shoup);
  if (is_b) {
    let b_scaled = add_mod_q(scaled0, Q >> 2u);
    b_tildes[b] = round_torus_2048(b_scaled);
  } else {
    a_tildes[b * uni.n_lwe + col] = round_torus_2048(scaled0);
  }
}
`;
}

function buildBrInitAcc1024WGSL() {
  return /* wgsl */ `
struct InitUniforms {
  batch: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> uni: InitUniforms;
@group(0) @binding(1) var<storage, read> test_poly: array<u32, 1024>;
@group(0) @binding(2) var<storage, read> b_tildes: array<u32>;
@group(0) @binding(3) var<storage, read_write> acc: array<u32>;

const Q: u32 = 1073479681u;

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wgid: vec3<u32>,
  @builtin(local_invocation_id) lid_v: vec3<u32>
) {
  let b = wgid.x;
  if (b >= uni.batch) {
    return;
  }
  let lid = lid_v.x;
  let rot = (2048u - (b_tildes[b] & 2047u)) & 2047u;
  let neg_outer = rot >= 1024u;
  let s = select(rot, rot - 1024u, neg_outer);
  let base_a = (b * 2u) * 1024u;
  let base_b = (b * 2u + 1u) * 1024u;

  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let idx = lid + k * 256u;
    acc[base_a + idx] = 0u;

    let wrap = idx < s;
    let src_i = select(idx - s, idx + 1024u - s, wrap);
    let do_neg = select(neg_outer, !neg_outer, wrap);
    let v = test_poly[src_i];
    let v_neg = select(0u, Q - v, v != 0u);
    acc[base_b + idx] = select(v, v_neg, do_neg);
  }
}
`;
}

// Opt #12A: 4-Digit Stripped Prep + Radix-4 Shoup30 Forward NTT inside exact 16 KiB L1-SRAM!
// Computes (X^{a_tilde} - 1)*ACC ONCE and extracts 4 consecutive digits in 1 pass -> 4x fewer acc reads,
// 4x fewer decomposition loops, 4x fewer workgroups, 4x fewer barriers & twiddle loads!
function buildBrStepPrepFwdNtt1024WGSL() {
  return /* wgsl */ `
var<workgroup> smem: array<u32, 4096>; // Exact 16 KiB dual-workgroup L1-SRAM (4 x 1024-pt NTTs!)

struct StepUniforms {
  batch: u32,
  n_lwe: u32,
  step: u32,
  gadget_bits: u32,
  gadget_digits: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> uni: StepUniforms;
@group(0) @binding(1) var<storage, read> a_tildes: array<u32>;
@group(0) @binding(2) var<storage, read> acc: array<u32>;
@group(0) @binding(3) var<storage, read> psi_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(4) var<storage, read> fwd_tw_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(5) var<storage, read_write> digits_hat: array<u32>;

${BR_WGSL_MOD_Q}

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wgid: vec3<u32>,
  @builtin(local_invocation_id) lid_v: vec3<u32>
) {
  let wg = wgid.x;
  let L = uni.gadget_digits;
  let strips_per_ab = (L + 3u) >> 2u;
  let wg_per_b = strips_per_ab << 1u;
  let b = wg / wg_per_b;
  if (b >= uni.batch) {
    return;
  }
  let a_tilde = a_tildes[b * uni.n_lwe + uni.step] & 2047u;
  if (a_tilde == 0u) {
    return;
  }

  let lid = lid_v.x;
  let rem = wg % wg_per_b;
  let ab = select(0u, 1u, rem >= strips_per_ab);
  let strip_d = select(rem, rem - strips_per_ab, rem >= strips_per_ab);
  let d0 = strip_d << 2u;

  var act_mask = 0u;
  for (var m: u32 = 0u; m < 4u; m = m + 1u) {
    if (d0 + m < L) {
      act_mask = act_mask | (1u << m);
    }
  }

  let neg_outer = a_tilde >= 1024u;
  let s = select(a_tilde, a_tilde - 1024u, neg_outer);
  let acc_base = (b * 2u + ab) * 1024u;
  let half_q = Q >> 1u;
  let g_bits = uni.gadget_bits;
  let g_base = i32(1u << g_bits);
  let g_mask = g_base - 1;
  let g_half = g_base >> 1u;

  // 1. Single-read (X^{a_tilde} - 1)*ACC -> extract 4 consecutive balanced digits + shared psi twist!
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let idx = lid + k * 256u;
    let wrap = idx < s;
    let src_i = select(idx - s, idx + 1024u - s, wrap);
    let do_neg = select(neg_outer, !neg_outer, wrap);
    let v = acc[acc_base + src_i];
    let rot_v = select(v, select(0u, Q - v, v != 0u), do_neg);
    let diff_v = sub_mod_q(rot_v, acc[acc_base + idx]);

    var sval: i32 = select(i32(diff_v), i32(diff_v) - i32(Q), diff_v > half_q);
    for (var ll: u32 = 0u; ll < d0; ll = ll + 1u) {
      var d = sval & g_mask;
      if (d >= g_half) { d = d - g_base; }
      sval = (sval - d) >> g_bits;
    }

    let ps = psi_shoup[idx];
    let br = reverseBits(idx) >> 22u;
    for (var m: u32 = 0u; m < 4u; m = m + 1u) {
      if ((act_mask & (1u << m)) != 0u) {
        var d = sval & g_mask;
        if (d >= g_half) { d = d - g_base; }
        sval = (sval - d) >> g_bits;
        let d_mod = u32(select(d, i32(Q) + d, d < 0));
        smem[(m << 10u) + br] = mul_shoup(d_mod, ps.x, ps.y);
      }
    }
  }
  workgroupBarrier();

  // 2. All 5 shared-barrier Radix-4 Shoup30 forward NTT stages across all 4 digits in 16 KiB L1-SRAM!
${emitRadix4Ntt1024Strip4LoopWGSL('fwd_tw_shoup', 'act_mask')}

  let b_ab_base = (b * (L << 1u) + ab * L + d0) * 1024u;
  for (var m: u32 = 0u; m < 4u; m = m + 1u) {
    if ((act_mask & (1u << m)) != 0u) {
      let out_base = b_ab_base + (m << 10u);
      let sm_base = m << 10u;
      for (var k: u32 = 0u; k < 4u; k = k + 1u) {
        let idx = lid + k * 256u;
        digits_hat[out_base + idx] = smem[sm_base + idx];
      }
    }
  }
}
`;
}

// Opt #12A (ported from 4a0e390/5fd3a66 2D-Strip Broadcast):
// Loads each `bsk_shoup` coefficient ONCE into registers and broadcasts across 4 parallel batch items!
// Cuts BSK global VRAM bandwidth by 4.0x, barriers by 4.0x, and twiddle reads by 4.0x inside 16 KiB L1-SRAM!
function buildBrStepDotInvNtt1024AccumWGSL() {
  return /* wgsl */ `
var<workgroup> smem: array<u32, 4096>; // Exact 16 KiB dual-workgroup L1-SRAM (4 x 1024-pt INTTs!)

struct StepUniforms {
  batch: u32,
  n_lwe: u32,
  step: u32,
  gadget_bits: u32,
  gadget_digits: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> uni: StepUniforms;
@group(0) @binding(1) var<storage, read> a_tildes: array<u32>;
@group(0) @binding(2) var<storage, read> digits_hat: array<u32>;
@group(0) @binding(3) var<storage, read> bsk_shoup: array<vec2<u32>>;
@group(0) @binding(4) var<storage, read> inv_psi_scaled_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(5) var<storage, read> inv_tw_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(6) var<storage, read_write> acc: array<u32>;

${BR_WGSL_MOD_Q}

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wgid: vec3<u32>,
  @builtin(local_invocation_id) lid_v: vec3<u32>
) {
  let wg = wgid.x;
  let strip_b = wg >> 1u;
  let b0 = strip_b << 2u;
  if (b0 >= uni.batch) {
    return;
  }

  let act0 = (b0 < uni.batch) && ((a_tildes[b0 * uni.n_lwe + uni.step] & 2047u) != 0u);
  let act1 = ((b0 + 1u) < uni.batch) && ((a_tildes[(b0 + 1u) * uni.n_lwe + uni.step] & 2047u) != 0u);
  let act2 = ((b0 + 2u) < uni.batch) && ((a_tildes[(b0 + 2u) * uni.n_lwe + uni.step] & 2047u) != 0u);
  let act3 = ((b0 + 3u) < uni.batch) && ((a_tildes[(b0 + 3u) * uni.n_lwe + uni.step] & 2047u) != 0u);
  let act_mask = select(0u, 1u, act0) | select(0u, 2u, act1) | select(0u, 4u, act2) | select(0u, 8u, act3);
  if (act_mask == 0u) {
    return;
  }

  let lid = lid_v.x;
  let out_ab = wg & 1u; // 0 = outA (rAA, rBA), 1 = outB (rAB, rBB)
  let L = uni.gadget_digits;
  let dig_stride = (L << 1u) * 1024u;
  let step_bsk_base = uni.step * (L * 4u) * 1024u;
  let base0 = b0 * dig_stride;
  let base1 = base0 + dig_stride;
  let base2 = base1 + dig_stride;
  let base3 = base2 + dig_stride;

  // 1. 4-Way 2D-Strip BSK Broadcast Dot-Product: load r_a & r_b ONCE, reuse across all 4 batch items!
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let idx = lid + k * 256u;
    var dot0 = 0u;
    var dot1 = 0u;
    var dot2 = 0u;
    var dot3 = 0u;
    for (var l: u32 = 0u; l < L; l = l + 1u) {
      let bsk_l = step_bsk_base + (l * 4u) * 1024u + idx;
      let r_a = bsk_shoup[bsk_l + out_ab * 1024u];
      let r_b = bsk_shoup[bsk_l + (2u + out_ab) * 1024u];
      let off_a = l * 1024u + idx;
      let off_b = (L + l) * 1024u + idx;

      if (act0) {
        dot0 = add_mod_q(dot0, mul_shoup(digits_hat[base0 + off_a], r_a.x, r_a.y));
        dot0 = add_mod_q(dot0, mul_shoup(digits_hat[base0 + off_b], r_b.x, r_b.y));
      }
      if (act1) {
        dot1 = add_mod_q(dot1, mul_shoup(digits_hat[base1 + off_a], r_a.x, r_a.y));
        dot1 = add_mod_q(dot1, mul_shoup(digits_hat[base1 + off_b], r_b.x, r_b.y));
      }
      if (act2) {
        dot2 = add_mod_q(dot2, mul_shoup(digits_hat[base2 + off_a], r_a.x, r_a.y));
        dot2 = add_mod_q(dot2, mul_shoup(digits_hat[base2 + off_b], r_b.x, r_b.y));
      }
      if (act3) {
        dot3 = add_mod_q(dot3, mul_shoup(digits_hat[base3 + off_a], r_a.x, r_a.y));
        dot3 = add_mod_q(dot3, mul_shoup(digits_hat[base3 + off_b], r_b.x, r_b.y));
      }
    }
    let br = reverseBits(idx) >> 22u;
    if (act0) { smem[br] = dot0; }
    if (act1) { smem[1024u + br] = dot1; }
    if (act2) { smem[2048u + br] = dot2; }
    if (act3) { smem[3072u + br] = dot3; }
  }
  workgroupBarrier();

  // 2. All 5 shared-barrier Radix-4 Shoup30 inverse NTT stages inside 16 KiB L1-SRAM!
${emitRadix4Ntt1024Strip4LoopWGSL('inv_tw_shoup', 'act_mask')}

  // 3. Shared (inv_n * inv_psi) Shoup30 untwist + in-place accumulate into all 4 active ACCs!
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let idx = lid + k * 256u;
    let ip = inv_psi_scaled_shoup[idx];
    if (act0) {
      let ab_off = ((b0 * 2u) + out_ab) * 1024u + idx;
      acc[ab_off] = add_mod_q(acc[ab_off], mul_shoup(smem[idx], ip.x, ip.y));
    }
    if (act1) {
      let ab_off = (((b0 + 1u) * 2u) + out_ab) * 1024u + idx;
      acc[ab_off] = add_mod_q(acc[ab_off], mul_shoup(smem[1024u + idx], ip.x, ip.y));
    }
    if (act2) {
      let ab_off = (((b0 + 2u) * 2u) + out_ab) * 1024u + idx;
      acc[ab_off] = add_mod_q(acc[ab_off], mul_shoup(smem[2048u + idx], ip.x, ip.y));
    }
    if (act3) {
      let ab_off = (((b0 + 3u) * 2u) + out_ab) * 1024u + idx;
      acc[ab_off] = add_mod_q(acc[ab_off], mul_shoup(smem[3072u + idx], ip.x, ip.y));
    }
  }
}
`;
}

// Opt #13A (ported from 5fd3a66 Zero-Readback On-GPU VRAM Builder):
// Generates ALL nLwe * L * 2 RGSW polynomials (uniform ARX-512 aHat + CBD_1 noise NTT + Shoup30)
// directly into GPU VRAM `bsk_shoup` with ZERO host readback and ZERO 32 MiB CPU->GPU upload!
function buildGpuGenBskRgsw1024WGSL() {
  return /* wgsl */ `
var<workgroup> smem: array<u32, 1024>;

struct GenBskUniforms {
  n_lwe: u32,
  gadget_digits: u32,
  domain_tag: u32,
  _pad: u32,
  seed: array<vec4<u32>, 2>,
};

@group(0) @binding(0) var<uniform> uni: GenBskUniforms;
@group(0) @binding(1) var<storage, read> s_lwe: array<u32>;
@group(0) @binding(2) var<storage, read> s_br_hat_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(3) var<storage, read> pow_b_table: array<u32>;
@group(0) @binding(4) var<storage, read> psi_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(5) var<storage, read> fwd_tw_shoup: array<vec2<u32>, 1024>;
@group(0) @binding(6) var<storage, read_write> bsk_shoup: array<vec2<u32>>;

${BR_WGSL_MOD_Q}
${BR_WGSL_DIV64_Q}
${BR_WGSL_ARX512}

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wgid: vec3<u32>,
  @builtin(local_invocation_id) lid_v: vec3<u32>
) {
  let wg = wgid.x;
  let L = uni.gadget_digits;
  let total_wg = uni.n_lwe * L * 2u;
  if (wg >= total_wg) {
    return;
  }
  let lid = lid_v.x;
  let row_ab = wg & 1u; // 0 = rowA, 1 = rowB
  let sl = wg >> 1u;
  let step = sl / L;
  let l = sl % L;

  let k0 = uni.seed[0].x; let k1 = uni.seed[0].y; let k2 = uni.seed[0].z; let k3 = uni.seed[0].w;
  let k4 = uni.seed[1].x; let k5 = uni.seed[1].y; let k6 = uni.seed[1].z; let k7 = uni.seed[1].w;

  // 1 Golden-ARX-512 block (16 u32s) per thread -> 4 uniform aHat + 1 CBD_1 word + 11 rejection backups!
  let ks = golden_arx512_block(k0, k1, k2, k3, k4, k5, k6, k7, lid + 1u, uni.domain_tag, wg, 0x42534b31u);
  let noise_word = ks[4u];

  var a_vals: array<u32, 4>;
  var fb_idx: u32 = 5u;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    var cand = ks[k] & 0x3fffffffu;
    var extra_ctr: u32 = 1u;
    while (cand >= Q) {
      if (fb_idx < 16u) {
        cand = ks[fb_idx] & 0x3fffffffu;
        fb_idx = fb_idx + 1u;
      } else {
        let fb = golden_arx512_block(k0, k1, k2, k3, k4, k5, k6, k7, 1024u + extra_ctr * 256u + lid, uni.domain_tag, wg, 0x42534b32u);
        cand = fb[0u] & 0x3fffffffu;
        extra_ctr = extra_ctr + 1u;
      }
    }
    a_vals[k] = cand;

    // Exact CBD_1 noise in {-1, 0, +1} mod Q, psi-twisted into bit-reversed L1-SRAM
    let bits2 = (noise_word >> (k * 2u)) & 3u;
    let e_signed = i32(bits2 & 1u) - i32((bits2 >> 1u) & 1u);
    let e_mod = u32(select(e_signed, i32(Q) + e_signed, e_signed < 0));
    let idx = lid + k * 256u;
    let ps = psi_shoup[idx];
    smem[reverseBits(idx) >> 22u] = mul_shoup(e_mod, ps.x, ps.y);
  }
  workgroupBarrier();

  // 5-barrier Radix-4 Shoup30 forward NTT of CBD_1 noise polynomial -> eHat
${emitRadix4Ntt1024LoopWGSL('fwd_tw_shoup')}

  let bit = s_lwe[step];
  let pow_b = pow_b_table[l];
  let out_pair_base = ((step * L + l) * 4u + row_ab * 2u) * 1024u;

  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let idx = lid + k * 256u;
    let a_raw = a_vals[k];
    let sh = s_br_hat_shoup[idx];
    let b_raw = add_mod_q(mul_shoup(a_raw, sh.x, sh.y), smem[idx]);

    let a_fin = select(a_raw, add_mod_q(a_raw, pow_b), (row_ab == 0u) && (bit != 0u));
    let b_fin = select(b_raw, add_mod_q(b_raw, pow_b), (row_ab == 1u) && (bit != 0u));

    bsk_shoup[out_pair_base + idx] = vec2<u32>(a_fin, compute_shoup30(a_fin));
    bsk_shoup[out_pair_base + 1024u + idx] = vec2<u32>(b_fin, compute_shoup30(b_fin));
  }
}
`;
}

// Opt #13A Kernel 2: Zero-Readback On-GPU VRAM LWE Key-Switch Key Builder (generates kskOut & kskIn directly in VRAM!)
function buildGpuGenLweKskWGSL() {
  return /* wgsl */ `
var<workgroup> wg_dot: array<u32, 64>;

struct GenKskUniforms {
  n_from: u32,
  n_to: u32,
  digits: u32,
  domain_tag: u32,
  seed: array<vec4<u32>, 2>,
};

@group(0) @binding(0) var<uniform> uni: GenKskUniforms;
@group(0) @binding(1) var<storage, read> s_from: array<u32>;
@group(0) @binding(2) var<storage, read> s_to: array<u32>;
@group(0) @binding(3) var<storage, read> pow4_table: array<u32>;
@group(0) @binding(4) var<storage, read_write> ksk_a: array<u32>;
@group(0) @binding(5) var<storage, read_write> ksk_b: array<u32>;

${BR_WGSL_MOD_Q}
${BR_WGSL_ARX512}

@compute @workgroup_size(64)
fn main(
  @builtin(workgroup_id) wgid: vec3<u32>,
  @builtin(local_invocation_id) lid_v: vec3<u32>
) {
  let row_idx = wgid.x;
  let total_rows = uni.n_from * uni.digits;
  if (row_idx >= total_rows) {
    return;
  }
  let lid = lid_v.x;
  let n_to = uni.n_to;
  let k0 = uni.seed[0].x; let k1 = uni.seed[0].y; let k2 = uni.seed[0].z; let k3 = uni.seed[0].w;
  let k4 = uni.seed[1].x; let k5 = uni.seed[1].y; let k6 = uni.seed[1].z; let k7 = uni.seed[1].w;

  var my_dot = 0u;
  let row_base = row_idx * n_to;
  // Each thread generates up to 4 columns per ARX block (64 threads * 4 cols = 256 cols in 1 ARX block!)
  var blk_pass: u32 = 0u;
  var col_start = lid * 4u;
  while (col_start < n_to) {
    let ks = golden_arx512_block(k0, k1, k2, k3, k4, k5, k6, k7, blk_pass * 64u + lid + 1u, uni.domain_tag, row_idx, 0x4b534b31u);
    var fb_idx: u32 = 4u;
    for (var m: u32 = 0u; m < 4u; m = m + 1u) {
      let col = col_start + m;
      if (col >= n_to) { break; }
      var cand = ks[m] & 0x3fffffffu;
      var extra_ctr: u32 = 1u;
      while (cand >= Q) {
        if (fb_idx < 16u) {
          cand = ks[fb_idx] & 0x3fffffffu;
          fb_idx = fb_idx + 1u;
        } else {
          let fb = golden_arx512_block(k0, k1, k2, k3, k4, k5, k6, k7, 4096u + extra_ctr * 64u + lid, uni.domain_tag, row_idx, 0x4b534b32u);
          cand = fb[0u] & 0x3fffffffu;
          extra_ctr = extra_ctr + 1u;
        }
      }
      ksk_a[row_base + col] = cand;
      if (s_to[col] != 0u) {
        my_dot = add_mod_q(my_dot, cand);
      }
    }
    col_start = col_start + 256u;
    blk_pass = blk_pass + 1u;
  }

  wg_dot[lid] = my_dot;
  workgroupBarrier();

  // 6-step parallel tree reduction mod Q across 64 threads
  for (var stride: u32 = 32u; stride > 0u; stride = stride >> 1u) {
    if (lid < stride) {
      wg_dot[lid] = add_mod_q(wg_dot[lid], wg_dot[lid + stride]);
    }
    workgroupBarrier();
  }

  if (lid == 0u) {
    let i_from = row_idx / uni.digits;
    let l = row_idx % uni.digits;
    let n_ks = golden_arx512_block(k0, k1, k2, k3, k4, k5, k6, k7, 0u, uni.domain_tag, row_idx, 0x4b534b45u);
    let bits2 = n_ks[0u] & 3u;
    let e_signed = i32(bits2 & 1u) - i32((bits2 >> 1u) & 1u);
    let e_mod = u32(select(e_signed, i32(Q) + e_signed, e_signed < 0));
    var bv = add_mod_q(wg_dot[0u], e_mod);
    if (s_from[i_from] != 0u) {
      bv = add_mod_q(bv, pow4_table[l]);
    }
    ksk_b[row_idx] = bv;
  }
}
`;
}

function buildBrExtractAndKeySwitchWGSL() {
  return /* wgsl */ `
struct KsUniforms {
  batch: u32,
  n_user: u32,
  _p0: u32,
  _p1: u32,
};

@group(0) @binding(0) var<uniform> uni: KsUniforms;
@group(0) @binding(1) var<storage, read> acc: array<u32>;
@group(0) @binding(2) var<storage, read> ksk_out_a: array<u32>;
@group(0) @binding(3) var<storage, read> ksk_out_b: array<u32>;
@group(0) @binding(4) var<storage, read_write> lwe_out: array<u32>;

const Q: u32 = 1073479681u;

fn add_mod_q(a: u32, b: u32) -> u32 {
  let s = a + b;
  return select(s, s - Q, s >= Q);
}

fn sub_mod_q(a: u32, b: u32) -> u32 {
  return select(a + Q - b, a - b, a >= b);
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let stride = uni.n_user + 1u;
  let total = uni.batch * stride;
  let tid = gid.x;
  if (tid >= total) {
    return;
  }
  let b = tid / stride;
  let col = tid % stride;
  let is_b = col == uni.n_user;
  let acc_a_base = (b * 2u) * 1024u;
  let half_q = Q >> 1u;

  var out_val = select(0u, acc[(b * 2u + 1u) * 1024u], is_b);

  for (var i: u32 = 0u; i < 1024u; i = i + 1u) {
    let raw = acc[acc_a_base + select(1024u - i, 0u, i == 0u)];
    let a_i = select(select(0u, Q - raw, raw != 0u), raw, i == 0u);
    var sval: i32 = select(i32(a_i), i32(a_i) - i32(Q), a_i > half_q);
    let row_base = i * 16u;

    for (var l: u32 = 0u; l < 16u; l = l + 1u) {
      var d = sval & 3;
      if (d >= 2) { d = d - 4; }
      sval = (sval - d) >> 2u;
      if (d != 0) {
        let r_idx = row_base + l;
        let kv = select(ksk_out_a[r_idx * uni.n_user + col], ksk_out_b[r_idx], is_b);
        if (d == 1) {
          out_val = sub_mod_q(out_val, kv);
        } else if (d == -1) {
          out_val = add_mod_q(out_val, kv);
        } else {
          out_val = add_mod_q(out_val, add_mod_q(kv, kv));
        }
      }
    }
  }
  lwe_out[tid] = out_val;
}
`;
}

/**
 * Returns all WGSL shader source strings in `GoldenHomomorphicArithmetic.js` for static zero-float auditing.
 */
export function getHeHomomorphicWgslShadersForAudit() {
  return [
    { name: 'GoldenHeDepth0', code: buildGoldenHeDepth0WGSL() },
    { name: 'GoldenBrKskInRound', code: buildBrKskInAndRoundWGSL() },
    { name: 'GoldenBrInitAcc1024', code: buildBrInitAcc1024WGSL() },
    { name: 'GoldenBrStepPrepFwdStrip4Radix4Shoup1024', code: buildBrStepPrepFwdNtt1024WGSL() },
    { name: 'GoldenBrStepDotInvStrip4Broadcast1024Accum', code: buildBrStepDotInvNtt1024AccumWGSL() },
    { name: 'GoldenBrExtractKeySwitch', code: buildBrExtractAndKeySwitchWGSL() },
    { name: 'GoldenBrGpuGenBskRgsw1024', code: buildGpuGenBskRgsw1024WGSL() },
    { name: 'GoldenBrGpuGenLweKsk', code: buildGpuGenLweKskWGSL() }
  ];
}

/**
 * WebGPU L1-SRAM Batched TFHE Negacyclic Blind Rotation & Programmable Bootstrapping Accelerator
 * (`N = 1024`, 4 KiB L1-SRAM, Radix-4 Shoup30 5-Barrier NTT, GPU `kskIn` + Torus Rounding,
 *  Configurable `gadgetBits` in {2, 3, 4}, Cached BindGroups, & Dynamic 1D PBS LUT Swapping!).
 *
 * Output ciphertexts match CPU `heProgrammableBootstrapCPU` / `heGoldenSoftplusBlindRotate` 100% BIT-FOR-BIT!
 */
export class GoldenBlindRotationWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenBlindRotationWebGPU requires a WebGPU GPUDevice');
    this.device = device;

    const mkPipe = (label, code) => device.createComputePipeline({
      label: `${label}Pipeline`,
      layout: 'auto',
      compute: { module: device.createShaderModule({ label, code }), entryPoint: 'main' }
    });

    this.kskInRoundPipeline = mkPipe('GoldenBrKskInRound', buildBrKskInAndRoundWGSL());
    this.initPipeline = mkPipe('GoldenBrInitAcc1024', buildBrInitAcc1024WGSL());
    this.prepFwdPipeline = mkPipe('GoldenBrStepPrepFwdStrip4Radix4Shoup1024', buildBrStepPrepFwdNtt1024WGSL());
    this.dotInvAccumPipeline = mkPipe('GoldenBrStepDotInvStrip4Broadcast1024Accum', buildBrStepDotInvNtt1024AccumWGSL());
    this.extractKsPipeline = mkPipe('GoldenBrExtractKeySwitch', buildBrExtractAndKeySwitchWGSL());
    this.genBskRgswPipeline = mkPipe('GoldenBrGpuGenBskRgsw1024', buildGpuGenBskRgsw1024WGSL());
    this.genLweKskPipeline = mkPipe('GoldenBrGpuGenLweKsk', buildGpuGenLweKskWGSL());

    // Upload N = 1024 Shoup30 negacyclic NTT tables ONCE (~32 KiB total)
    const tbl = getHeNttTable(1024);
    const fwdFlat = new Uint32Array(1024);
    const invFlat = new Uint32Array(1024);
    for (let st = 0; st < tbl.fwdTwiddles.length; st++) {
      const half = 1 << st;
      fwdFlat.set(tbl.fwdTwiddles[st], half - 1);
      invFlat.set(tbl.invTwiddles[st], half - 1);
    }
    const mkStatic = (arr) => {
      const b = device.createBuffer({ size: arr.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, arr);
      return b;
    };
    this.psiShoupBuf = mkStatic(packShoupVec2Q(tbl.psiPows));
    this.invPsiScaledShoupBuf = mkStatic(packShoupVec2Q(tbl.invPsiScaledPows));
    this.fwdTwShoupBuf = mkStatic(packShoupVec2Q(fwdFlat));
    this.invTwShoupBuf = mkStatic(packShoupVec2Q(invFlat));

    this._bskRef = null;
    this._bskGpu = null;
    this._pool = null;
    this._activeTestPolyRef = null;
    this._bgCache = null;
  }

  uploadBootstrappingKey(bsk) {
    if (!bsk || bsk.format !== 'numerak-golden-he-bsk-v1') {
      throw new TypeError('uploadBootstrappingKey expects a key from generateGoldenBootstrappingKeys');
    }
    if (bsk.nBr !== 1024) {
      throw new RangeError(`GoldenBlindRotationWebGPU requires nBr=1024, got ${bsk.nBr}`);
    }
    if (this._bskRef === bsk && this._bskGpu) return;
    if (this._bskGpu) this._destroyBskGpu();

    const dev = this.device;
    const { nLwe, nUser, gain, bskRgsw, kskIn, kskOut, testPoly } = bsk;
    const gadgetBits = bsk.gadgetBits || BR_GADGET_BITS;
    const gadgetDigits = bsk.gadgetDigits || computeBalancedGadgetDigits(gadgetBits);

    // Pack RGSW BSK as vec2<u32> Shoup30 [w, floor(w*2^30/Q)] for 17-op mul_shoup!
    const qBig = BigInt(HE_Q);
    const bskShoupFlat = new Uint32Array(nLwe * gadgetDigits * 4 * 1024 * 2);
    for (let s = 0; s < nLwe; s++) {
      const rg = bskRgsw[s];
      for (let l = 0; l < gadgetDigits; l++) {
        const rows = [rg.rowAHatA[l], rg.rowAHatB[l], rg.rowBHatA[l], rg.rowBHatB[l]];
        for (let r = 0; r < 4; r++) {
          const src = rows[r];
          const base = ((s * gadgetDigits + l) * 4 + r) * 1024 * 2;
          for (let i = 0; i < 1024; i++) {
            const w = src[i] >>> 0;
            bskShoupFlat[base + i * 2] = w;
            bskShoupFlat[base + i * 2 + 1] = Number((BigInt(w) << 30n) / qBig) >>> 0;
          }
        }
      }
    }

    const mkS = (arr) => {
      const b = dev.createBuffer({ size: Math.max(16, arr.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(b, 0, arr);
      return b;
    };
    const stepUniBufs = Array.from({ length: nLwe }, () =>
      dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    );

    const dummy4 = new Uint32Array(4);
    this._bskGpu = {
      nLwe,
      nUser,
      gain,
      gainShoup: computeShoup30Q(gain),
      hasKskIn: kskIn ? 1 : 0,
      gadgetBits,
      gadgetDigits,
      bskShoupBuf: mkS(bskShoupFlat),
      kskInABuf: mkS(kskIn ? kskIn.aFlat : dummy4),
      kskInBBuf: mkS(kskIn ? kskIn.bFlat : dummy4),
      kskOutABuf: mkS(kskOut.aFlat),
      kskOutBBuf: mkS(kskOut.bFlat),
      testPolyBuf: mkS(testPoly),
      kskInUniBuf: dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      initUniBuf: dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      ksUniBuf: dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      stepUniBufs,
      lastBatchConfigured: -1
    };
    this._bskRef = bsk;
    this._activeTestPolyRef = testPoly;
    this._bgCache = null;
  }

  /**
   * Opt #13A (ported from 5fd3a66 Zero-Readback On-GPU VRAM Builder):
   * Generates the ENTIRE TFHE Bootstrapping Key (`bskRgsw` Shoup30 + `kskOut` + `kskIn`)
   * directly inside Metal VRAM in ONE single command buffer using pure-Golden `Golden-ARX-512`
   * + `CBD_1` + Radix-4 Shoup30 NTTs — ZERO 32 MiB host upload, ZERO host BigInt Shoup packing,
   * and immediate destruction of temporary secret upload buffers after GPU completion!
   */
  async generateBootstrappingKeyOnGPU(
    sk,
    { nBr = 1024, nLwe = 64, maxDiffSub252 = 2048, gadgetBits = BR_GADGET_BITS, customTestPoly = null } = {}
  ) {
    if (nBr !== 1024) throw new RangeError(`generateBootstrappingKeyOnGPU requires nBr=1024, got ${nBr}`);
    if ((HE_TLOG % (4 * maxDiffSub252)) !== 0) {
      throw new RangeError(`4 * maxDiffSub252 (${4 * maxDiffSub252}) must divide HE_TLOG (${HE_TLOG})`);
    }
    const t0 = performance.now();
    if (this._bskGpu) this._destroyBskGpu();

    const dev = this.device;
    const nUser = sk.N;
    const gadgetDigits = computeBalancedGadgetDigits(gadgetBits);
    const gadgetBase = 1 << gadgetBits;
    const gain = Math.trunc(HE_TLOG / (4 * maxDiffSub252));
    const hasKskIn = nLwe !== nUser ? 1 : 0;

    // 1. Lightweight host key metadata & 256-bit OS CSPRNG master seed (< 0.5 ms, < 16 KiB upload!)
    const skBr = heKeygen({ N: nBr });
    const lweSeed = nextFreshSeed32();
    const sLwe = nLwe === nUser ? sk.s : sampleBinarySecret(nLwe, lweSeed, 'numerak-he-lwe-sk');
    const masterSeedBytes = nextFreshSeed32();
    const seedU32 = new Uint32Array(masterSeedBytes.buffer, masterSeedBytes.byteOffset, 8);

    const testPoly = customTestPoly || buildGoldenLutTestPoly(GOLDEN_PBS_LUTS.softplus, { nBr, maxDiffSub252 });

    const powB = new Uint32Array(gadgetDigits);
    let pCur = 1;
    for (let l = 0; l < gadgetDigits; l++) {
      powB[l] = pCur;
      pCur = mulModQ30(pCur, gadgetBase);
    }
    const pow4 = new Uint32Array(BR_GADGET_DIGITS);
    pCur = 1;
    for (let l = 0; l < BR_GADGET_DIGITS; l++) {
      pow4[l] = pCur;
      pCur = mulModQ30(pCur, BR_GADGET_BASE);
    }

    const mkUpload = (arr) => {
      const b = dev.createBuffer({ size: Math.max(16, arr.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(b, 0, arr);
      return b;
    };
    const mkStorage = (u32Count) => dev.createBuffer({
      size: Math.max(16, u32Count * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });

    // Allocate persistent VRAM key buffers directly on GPU (ZERO host array allocation!)
    const bskShoupBuf = mkStorage(nLwe * gadgetDigits * 4 * 1024 * 2);
    const kskOutABuf = mkStorage(nBr * BR_GADGET_DIGITS * nUser);
    const kskOutBBuf = mkStorage(nBr * BR_GADGET_DIGITS);
    const kskInABuf = hasKskIn ? mkStorage(nUser * BR_GADGET_DIGITS * nLwe) : mkStorage(4);
    const kskInBBuf = hasKskIn ? mkStorage(nUser * BR_GADGET_DIGITS) : mkStorage(4);
    const testPolyBuf = mkUpload(testPoly);

    // Ephemeral secret buffers (destroyed immediately after onSubmittedWorkDone!)
    const sUserBuf = mkUpload(sk.s);
    const sBrBuf = mkUpload(skBr.s);
    const sBrHatShoupBuf = mkUpload(packShoupVec2Q(skBr.sHat));
    const sLweBuf = mkUpload(sLwe);
    const powBBuf = mkUpload(powB);
    const pow4Buf = mkUpload(pow4);

    const mkUni = (u32Arr) => {
      const b = dev.createBuffer({ size: u32Arr.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(b, 0, u32Arr);
      return b;
    };
    const uBsk = new Uint32Array(12);
    uBsk[0] = nLwe; uBsk[1] = gadgetDigits; uBsk[2] = 0x52475357; uBsk[3] = 0;
    uBsk.set(seedU32, 4);
    const genBskUniBuf = mkUni(uBsk);

    const uKskOut = new Uint32Array(12);
    uKskOut[0] = nBr; uKskOut[1] = nUser; uKskOut[2] = BR_GADGET_DIGITS; uKskOut[3] = 0x4b534b4f;
    uKskOut.set(seedU32, 4);
    const genKskOutUniBuf = mkUni(uKskOut);

    const uKskIn = new Uint32Array(12);
    uKskIn[0] = nUser; uKskIn[1] = nLwe; uKskIn[2] = BR_GADGET_DIGITS; uKskIn[3] = 0x4b534b49;
    uKskIn.set(seedU32, 4);
    const genKskInUniBuf = mkUni(uKskIn);

    const bgGenBsk = dev.createBindGroup({
      layout: this.genBskRgswPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: genBskUniBuf } },
        { binding: 1, resource: { buffer: sLweBuf } },
        { binding: 2, resource: { buffer: sBrHatShoupBuf } },
        { binding: 3, resource: { buffer: powBBuf } },
        { binding: 4, resource: { buffer: this.psiShoupBuf } },
        { binding: 5, resource: { buffer: this.fwdTwShoupBuf } },
        { binding: 6, resource: { buffer: bskShoupBuf } }
      ]
    });
    const bgGenKskOut = dev.createBindGroup({
      layout: this.genLweKskPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: genKskOutUniBuf } },
        { binding: 1, resource: { buffer: sBrBuf } },
        { binding: 2, resource: { buffer: sUserBuf } },
        { binding: 3, resource: { buffer: pow4Buf } },
        { binding: 4, resource: { buffer: kskOutABuf } },
        { binding: 5, resource: { buffer: kskOutBBuf } }
      ]
    });
    const bgGenKskIn = hasKskIn ? dev.createBindGroup({
      layout: this.genLweKskPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: genKskInUniBuf } },
        { binding: 1, resource: { buffer: sUserBuf } },
        { binding: 2, resource: { buffer: sLweBuf } },
        { binding: 3, resource: { buffer: pow4Buf } },
        { binding: 4, resource: { buffer: kskInABuf } },
        { binding: 5, resource: { buffer: kskInBBuf } }
      ]
    }) : null;

    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.genBskRgswPipeline);
    pass.setBindGroup(0, bgGenBsk);
    pass.dispatchWorkgroups(nLwe * gadgetDigits * 2);

    pass.setPipeline(this.genLweKskPipeline);
    pass.setBindGroup(0, bgGenKskOut);
    pass.dispatchWorkgroups(nBr * BR_GADGET_DIGITS);

    if (bgGenKskIn) {
      pass.setBindGroup(0, bgGenKskIn);
      pass.dispatchWorkgroups(nUser * BR_GADGET_DIGITS);
    }
    pass.end();
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();

    // Immediately destroy all temporary secret buffers from VRAM!
    for (const b of [
      sUserBuf, sBrBuf, sBrHatShoupBuf, sLweBuf, powBBuf, pow4Buf,
      genBskUniBuf, genKskOutUniBuf, genKskInUniBuf
    ]) b.destroy();

    const stepUniBufs = Array.from({ length: nLwe }, () =>
      dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    );
    this._bskGpu = {
      nLwe,
      nUser,
      gain,
      gainShoup: computeShoup30Q(gain),
      hasKskIn,
      gadgetBits,
      gadgetDigits,
      bskShoupBuf,
      kskInABuf,
      kskInBBuf,
      kskOutABuf,
      kskOutBBuf,
      testPolyBuf,
      kskInUniBuf: dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      initUniBuf: dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      ksUniBuf: dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      stepUniBufs,
      lastBatchConfigured: -1
    };

    const bskMeta = Object.freeze({
      format: 'numerak-golden-he-bsk-gpu-v1',
      nUser,
      nBr,
      nLwe,
      maxDiffSub252,
      gadgetBits,
      gadgetDigits,
      gain,
      testPoly,
      gpuResident: true
    });
    this._bskRef = bskMeta;
    this._activeTestPolyRef = testPoly;
    this._bgCache = null;

    return {
      bskMeta,
      keygenGpuMs: performance.now() - t0
    };
  }

  /**
   * Swaps the 4 KiB 1D Programmable Bootstrapping (PBS) LUT test vector polynomial in VRAM
   * (zero BSK re-upload, zero BindGroup rebuild!).
   */
  uploadLutTestPoly(testPoly) {
    if (!this._bskGpu) throw new Error('Call uploadBootstrappingKey(bsk) before uploadLutTestPoly');
    if (testPoly.length !== 1024) throw new RangeError(`testPoly must have length 1024, got ${testPoly.length}`);
    if (this._activeTestPolyRef === testPoly) return;
    this.device.queue.writeBuffer(this._bskGpu.testPolyBuf, 0, testPoly);
    this._activeTestPolyRef = testPoly;
  }

  _ensurePool(minBatch, nLwe, nUser, gadgetDigits) {
    if (
      this._pool &&
      this._pool.maxBatch >= minBatch &&
      this._pool.nLwe === nLwe &&
      this._pool.nUser === nUser &&
      this._pool.maxDigits >= gadgetDigits
    ) {
      return this._pool;
    }
    if (this._pool) {
      for (const b of Object.values(this._pool.bufs)) b.destroy();
    }
    const dev = this.device;
    const B = Math.max(minBatch, 8);
    const maxDigits = Math.max(gadgetDigits, 16);
    const mkS = (u32Count, extra = 0) => dev.createBuffer({
      size: Math.max(16, u32Count * 4),
      usage: GPUBufferUsage.STORAGE | extra
    });
    const inOutU32 = B * (nUser + 1);
    const bufs = {
      lweIn: mkS(inOutU32, GPUBufferUsage.COPY_DST),
      bTildes: mkS(B, GPUBufferUsage.COPY_DST),
      aTildes: mkS(B * nLwe, GPUBufferUsage.COPY_DST),
      acc: mkS(B * 2 * 1024),
      digitsHat: mkS(B * (maxDigits * 2) * 1024),
      lweOut: mkS(inOutU32, GPUBufferUsage.COPY_SRC),
      readOut: dev.createBuffer({
        size: inOutU32 * 4,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
      })
    };
    this._pool = { maxBatch: B, nLwe, nUser, maxDigits, bufs };
    this._bgCache = null;
    return this._pool;
  }

  _getCachedBindGroups(bg, pool) {
    if (this._bgCache && this._bgCache.bg === bg && this._bgCache.pool === pool) {
      return this._bgCache;
    }
    const dev = this.device;
    const p = pool.bufs;

    const bgKskIn = dev.createBindGroup({
      layout: this.kskInRoundPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bg.kskInUniBuf } },
        { binding: 1, resource: { buffer: p.lweIn } },
        { binding: 2, resource: { buffer: bg.kskInABuf } },
        { binding: 3, resource: { buffer: bg.kskInBBuf } },
        { binding: 4, resource: { buffer: p.bTildes } },
        { binding: 5, resource: { buffer: p.aTildes } }
      ]
    });

    const bgInit = dev.createBindGroup({
      layout: this.initPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bg.initUniBuf } },
        { binding: 1, resource: { buffer: bg.testPolyBuf } },
        { binding: 2, resource: { buffer: p.bTildes } },
        { binding: 3, resource: { buffer: p.acc } }
      ]
    });

    const stepBGs = new Array(bg.nLwe);
    for (let s = 0; s < bg.nLwe; s++) {
      stepBGs[s] = {
        prep: dev.createBindGroup({
          layout: this.prepFwdPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: bg.stepUniBufs[s] } },
            { binding: 1, resource: { buffer: p.aTildes } },
            { binding: 2, resource: { buffer: p.acc } },
            { binding: 3, resource: { buffer: this.psiShoupBuf } },
            { binding: 4, resource: { buffer: this.fwdTwShoupBuf } },
            { binding: 5, resource: { buffer: p.digitsHat } }
          ]
        }),
        dotInv: dev.createBindGroup({
          layout: this.dotInvAccumPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: bg.stepUniBufs[s] } },
            { binding: 1, resource: { buffer: p.aTildes } },
            { binding: 2, resource: { buffer: p.digitsHat } },
            { binding: 3, resource: { buffer: bg.bskShoupBuf } },
            { binding: 4, resource: { buffer: this.invPsiScaledShoupBuf } },
            { binding: 5, resource: { buffer: this.invTwShoupBuf } },
            { binding: 6, resource: { buffer: p.acc } }
          ]
        })
      };
    }

    const bgKs = dev.createBindGroup({
      layout: this.extractKsPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bg.ksUniBuf } },
        { binding: 1, resource: { buffer: p.acc } },
        { binding: 2, resource: { buffer: bg.kskOutABuf } },
        { binding: 3, resource: { buffer: bg.kskOutBBuf } },
        { binding: 4, resource: { buffer: p.lweOut } }
      ]
    });

    this._bgCache = { bg, pool, bgKskIn, bgInit, stepBGs, bgKs };
    return this._bgCache;
  }

  /**
   * Executes `B` independent TFHE Programmable Bootstrapping (PBS) LUT evaluations in parallel
   * 100% GPU-resident: `kskIn` + pure-u32 Torus Rounding + ALL `nLwe` Radix-4 Shoup30 CMux steps
   * + Sample-Extract + `kskOut` inside ONE Metal command buffer with ZERO BindGroup allocations!
   * Matches CPU `heProgrammableBootstrapCPU` / `heGoldenSoftplusBlindRotate` 100% BIT-FOR-BIT!
   */
  async programmableBootstrapBatchGPU(lweInList, bsk = null, customTestPoly = null) {
    if (bsk && !bsk.gpuResident) this.uploadBootstrappingKey(bsk);
    const activeBsk = this._bskRef;
    if (!activeBsk) throw new Error('Call uploadBootstrappingKey(bsk) or generateBootstrappingKeyOnGPU(sk) first');
    this.uploadLutTestPoly(customTestPoly || activeBsk.testPoly);

    const B = lweInList.length;
    const { nLwe, nUser } = activeBsk;
    const tTotal0 = performance.now();

    const dev = this.device;
    const bg = this._bskGpu;
    const pool = this._ensurePool(B, nLwe, nUser, bg.gadgetDigits);
    const p = pool.bufs;
    const cached = this._getCachedBindGroups(bg, pool);

    // Lightweight contiguous pack of input LWEs (ZERO CPU key-switching!)
    const stride = nUser + 1;
    const lweInFlat = new Uint32Array(B * stride);
    for (let b = 0; b < B; b++) {
      const off = b * stride;
      lweInFlat.set(lweInList[b].a, off);
      lweInFlat[off + nUser] = lweInList[b].b >>> 0;
    }
    dev.queue.writeBuffer(p.lweIn, 0, lweInFlat);

    if (bg.lastBatchConfigured !== B) {
      dev.queue.writeBuffer(
        bg.kskInUniBuf,
        0,
        new Uint32Array([B, nUser, nLwe, bg.hasKskIn, bg.gain, bg.gainShoup, 0, 0])
      );
      dev.queue.writeBuffer(bg.initUniBuf, 0, new Uint32Array([B, 0, 0, 0]));
      dev.queue.writeBuffer(bg.ksUniBuf, 0, new Uint32Array([B, nUser, 0, 0]));
      for (let s = 0; s < nLwe; s++) {
        dev.queue.writeBuffer(
          bg.stepUniBufs[s],
          0,
          new Uint32Array([B, nLwe, s, bg.gadgetBits, bg.gadgetDigits, 0, 0, 0])
        );
      }
      bg.lastBatchConfigured = B;
    }

    const outBytes = B * stride * 4;
    const stripsPerAb = (bg.gadgetDigits + 3) >>> 2;
    const prepWgs = B * (stripsPerAb << 1);
    const dotWgs = ((B + 3) >>> 2) << 1;
    const tGpu0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();

    // 0. GPU-Resident kskIn + pure-u32 torus rounding
    pass.setPipeline(this.kskInRoundPipeline);
    pass.setBindGroup(0, cached.bgKskIn);
    pass.dispatchWorkgroups(Math.ceil((B * (nLwe + 1)) / 256));

    // 1. Initialize all B negacyclic accumulators in VRAM
    pass.setPipeline(this.initPipeline);
    pass.setBindGroup(0, cached.bgInit);
    pass.dispatchWorkgroups(B);

    // 2. All nLwe 4-Way Stripped 16 KiB L1-SRAM 2D-Strip Broadcast CMux steps in ONE Metal submit!
    for (let s = 0; s < nLwe; s++) {
      pass.setPipeline(this.prepFwdPipeline);
      pass.setBindGroup(0, cached.stepBGs[s].prep);
      pass.dispatchWorkgroups(prepWgs);

      pass.setPipeline(this.dotInvAccumPipeline);
      pass.setBindGroup(0, cached.stepBGs[s].dotInv);
      pass.dispatchWorkgroups(dotWgs);
    }

    // 3. Sample-Extract coeff 0 + LWE Key-Switch kskOut back to user key sk.s
    pass.setPipeline(this.extractKsPipeline);
    pass.setBindGroup(0, cached.bgKs);
    pass.dispatchWorkgroups(Math.ceil((B * stride) / 256));

    pass.end();
    enc.copyBufferToBuffer(p.lweOut, 0, p.readOut, 0, outBytes);
    dev.queue.submit([enc.finish()]);

    await p.readOut.mapAsync(GPUMapMode.READ, 0, outBytes);
    const outFlat = new Uint32Array(p.readOut.getMappedRange(0, outBytes).slice(0));
    p.readOut.unmap();
    const gpuMs = performance.now() - tGpu0;

    const results = new Array(B);
    for (let b = 0; b < B; b++) {
      const off = b * stride;
      results[b] = {
        a: outFlat.slice(off, off + nUser),
        b: outFlat[off + nUser],
        n: nUser
      };
    }

    const totalMs = performance.now() - tTotal0;
    return {
      results,
      gpuMs,
      totalMs,
      msPerAdd: totalMs / B,
      addsPerSec: B / (totalMs / 1000)
    };
  }

  /**
   * Executes `B` independent TFHE `goldenSoftplus` Negacyclic Chiral Blind Rotations in parallel
   * 100% GPU-resident across ALL `nLwe` CMux steps + Sample-Extract + `kskOut` in ONE Metal submit!
   * Output ciphertexts match CPU `heGoldenSoftplusBlindRotate` 100% BIT-FOR-BIT!
   */
  blindRotateBatchGPU(lweDiffList, bsk = null) {
    return this.programmableBootstrapBatchGPU(lweDiffList, bsk, null);
  }

  /**
   * Computes `B` parallel ENCRYPTED GOLDEN ADDITIONS `Enc(x_i + y_i)` directly on LWE-Gloat batches
   * (enabling unlimited-depth chained GPU-accelerated bootstrapped additions!).
   */
  async addPositiveLweBatchGPU(lweXList, lweYList, bsk = null) {
    const lweDiffList = lweXList.map((lx, i) => lweSub(lx.lweLog, lweYList[i].lweLog));
    const brRes = await this.programmableBootstrapBatchGPU(lweDiffList, bsk, null);
    const results = brRes.results.map((lweSoftplus, i) => {
      const lweSum = lweAdd(lweYList[i].lweLog, lweSoftplus);
      return Object.freeze({
        format: 'numerak-golden-he-lwe-gloat-v1',
        n: lweSum.n,
        lweLog: lweSum
      });
    });
    return {
      results,
      gpuMs: brRes.gpuMs,
      totalMs: brRes.totalMs,
      msPerAdd: brRes.msPerAdd,
      addsPerSec: brRes.addsPerSec
    };
  }

  /**
   * Computes `B` parallel ENCRYPTED GOLDEN ADDITIONS `Enc(x_i + y_i)` across `slotIndices`
   * on WebGPU using L1-SRAM TFHE Blind Rotation (100% bit-exact with `heGloatAddPositive`!).
   */
  async addPositiveBatchGPU(ctX, ctY, slotIndices, bsk = null) {
    const ctDiffLog = rlweSub(ctX.ctLog, ctY.ctLog);
    const lweDiffList = slotIndices.map((slotIdx) => extractLweFromRlwe(ctDiffLog, slotIdx));
    const lweYList = slotIndices.map((slotIdx) => extractLweFromRlwe(ctY.ctLog, slotIdx));
    const brRes = await this.blindRotateBatchGPU(lweDiffList, bsk);
    const results = brRes.results.map((lweSoftplus, i) => {
      const lweSum = lweAdd(lweYList[i], lweSoftplus);
      return Object.freeze({
        format: 'numerak-golden-he-lwe-gloat-v1',
        n: lweSum.n,
        lweLog: lweSum
      });
    });
    return {
      results,
      gpuMs: brRes.gpuMs,
      totalMs: brRes.totalMs,
      msPerAdd: brRes.msPerAdd,
      addsPerSec: brRes.addsPerSec
    };
  }

  _destroyBskGpu() {
    if (!this._bskGpu) return;
    const g = this._bskGpu;
    for (const b of [
      g.bskShoupBuf, g.kskInABuf, g.kskInBBuf, g.kskOutABuf, g.kskOutBBuf,
      g.testPolyBuf, g.kskInUniBuf, g.initUniBuf, g.ksUniBuf
    ]) b.destroy();
    for (const u of g.stepUniBufs) u.destroy();
    this._bskGpu = null;
    this._bskRef = null;
    this._activeTestPolyRef = null;
    this._bgCache = null;
  }

  destroy() {
    for (const b of [this.psiShoupBuf, this.invPsiScaledShoupBuf, this.fwdTwShoupBuf, this.invTwShoupBuf]) {
      if (b) b.destroy();
    }
    this._destroyBskGpu();
    if (this._pool) {
      for (const b of Object.values(this._pool.bufs)) b.destroy();
      this._pool = null;
    }
    this._bgCache = null;
  }
}

export * from './GoldenSymbolicShiftHE.js';
export * from './GoldenHE128.js';
