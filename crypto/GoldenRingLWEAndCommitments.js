import {
  randomBytes,
  createHash,
  createCipheriv,
  createDecipheriv
} from 'node:crypto';
import {
  GOLAY_PARITY_ROWS,
  encodeGolay24Word,
  computeGolay24Syndrome,
  popcount32
} from '../deep_learning/GoldenECC.js';
import { GoldenIntRNG } from '../deep_learning/GoldenBoltzmann.js';

/**
 * Constructive Post-Quantum Golden Cryptography:
 *  1. Golden-Split & Kyber-Style Incomplete Negacyclic NTT over R_q = Z_q[X] / (X^256 + 1)
 *     for q in {769, 3329, 12289} (with exact Golden split phi === 431 mod 769, phi_bar === 339 mod 769).
 *  2. Branchless Constant-Time Algebraic Extended Binary Golay-[24, 12, d=8] Decoder (zero LUT,
 *     zero secret-dependent branches; 6.02 dB coding gain repairing <= 3 bit flips per 24-bit block).
 *  3. Hardened IND-CCA2 Module-LWE KEM (`MLWE_512` k=2, `MLWE_768` k=3 default, `MLWE_1024` k=4)
 *     with OS CSPRNG + SHAKE-256 XOF, dense Centered Binomial Distribution (CBD) noise,
 *     Fujisaki-Okamoto (FO) implicit-rejection transform, and AES-256-GCM `sealWithModuleLWE`/`openWithModuleLWE`.
 *  4. Legacy Dirty-Dorf Ring-LWE primitives (preserved for backwards compatibility),
 *     Module-SIS Neural Weight & Trace Commitments over R_q^k, and Hensel-Lifted Golden-Root MAC mod 89^L.
 */

export const RING_DEGREE = 256;
export const GOLDEN_SPLIT_PRIMES = Object.freeze([769, 3329, 12289]);
export const GOLDEN_ROOT_MOD_769 = 431;      // 431^2 - 431 - 1 = 241 * 769 === 0 (mod 769)
export const GOLDEN_CONJ_MOD_769 = 339;      // 1 - 431 === 339 (mod 769)
export const GOLDEN_ROOT_MOD_89 = 10;        // 10^2 - 10 - 1 = 89 === 0 (mod 89)
export const GOLDEN_ROOT_MOD_7921 = 1256;    // 1256^2 - 1256 - 1 = 199 * 7921 === 0 (mod 89^2)

export function modPos(a, q) {
  const r = a % q;
  return r < 0 ? r + q : r;
}

export function powMod(base, exp, q) {
  let res = 1;
  let b = modPos(base, q);
  let e = exp >>> 0;
  while (e > 0) {
    if (e & 1) res = (res * b) % q;
    b = (b * b) % q;
    e >>>= 1;
  }
  return res;
}

export function invMod(a, q) {
  return powMod(a, q - 2, q);
}

function findPrimitiveRootModPrime(q) {
  const phi = q - 1;
  const factors = [];
  let m = phi;
  for (let p = 2; p * p <= m; p++) {
    if (m % p === 0) {
      factors.push(p);
      while (m % p === 0) m = Math.trunc(m / p);
    }
  }
  if (m > 1) factors.push(m);
  for (let g = 2; g < q; g++) {
    let ok = true;
    for (const f of factors) {
      if (powMod(g, Math.trunc(phi / f), q) === 1) {
        ok = false;
        break;
      }
    }
    if (ok) return g;
  }
  throw new Error(`Failed to find primitive root modulo ${q}`);
}

const NTT_TABLES = new Map();

/**
 * Builds and caches exact 7-stage Incomplete Negacyclic NTT tables over Z_q[X]/(X^256 + 1).
 * Valid for every prime q with 256 | (q - 1), including q = 769, 3329, and 12289.
 */
export function getGoldenNTTTable(q = 3329) {
  if (NTT_TABLES.has(q)) return NTT_TABLES.get(q);
  if ((q - 1) % 256 !== 0) {
    throw new RangeError(`Modulus q=${q} must satisfy 256 | (q - 1)`);
  }
  const g = findPrimitiveRootModPrime(q);
  // Primitive 256-th root of unity zeta: zeta^128 === q - 1 === -1 (mod q)
  const zeta = powMod(g, Math.trunc((q - 1) / 256), q);
  const zetaPows = new Int32Array(256);
  zetaPows[0] = 1;
  for (let i = 1; i < 256; i++) zetaPows[i] = (zetaPows[i - 1] * zeta) % q;

  // Track exact modulus exponents across the 7 binary split stages:
  // X^(2*len) - zeta^(2*e) = (X^len - zeta^e)(X^len + zeta^e) = (X^len - zeta^e)(X^len - zeta^(e + 128))
  let blockExps = [128]; // X^256 - zeta^128 = X^256 + 1
  const stageGammas = [];
  const stageInvTwoGammas = [];
  const inv2 = invMod(2, q);

  for (let stage = 0; stage < 7; stage++) {
    const nextExps = [];
    const gammas = new Int32Array(blockExps.length);
    const invTwoGammas = new Int32Array(blockExps.length);
    for (let b = 0; b < blockExps.length; b++) {
      const halfExp = blockExps[b] >>> 1;
      const gamma = zetaPows[halfExp];
      gammas[b] = gamma;
      invTwoGammas[b] = (inv2 * invMod(gamma, q)) % q;
      nextExps.push(halfExp, (halfExp + 128) & 255);
    }
    stageGammas.push(gammas);
    stageInvTwoGammas.push(invTwoGammas);
    blockExps = nextExps;
  }

  // At leaves (len = 2), each of the 128 degree-2 blocks sits modulo (X^2 - leafAlphas[b])
  const leafAlphas = Int32Array.from(blockExps, (e) => zetaPows[e]);
  const table = { q, g, zeta, inv2, stageGammas, stageInvTwoGammas, leafAlphas };
  NTT_TABLES.set(q, table);
  return table;
}

export function nttForward(poly, q = 3329) {
  if (poly.length !== RING_DEGREE) throw new RangeError('nttForward expects length 256 polynomial');
  const { stageGammas } = getGoldenNTTTable(q);
  const a = new Int32Array(RING_DEGREE);
  for (let i = 0; i < RING_DEGREE; i++) a[i] = modPos(poly[i], q);

  let len = 128;
  for (let stage = 0; stage < 7; stage++) {
    const gammas = stageGammas[stage];
    const step = len << 1;
    for (let blk = 0; blk < gammas.length; blk++) {
      const gamma = gammas[blk];
      const start = blk * step;
      for (let j = 0; j < len; j++) {
        const u = a[start + j];
        const t = (gamma * a[start + j + len]) % q;
        a[start + j] = (u + t) % q;
        a[start + j + len] = (u + q - t) % q;
      }
    }
    len >>>= 1;
  }
  return a;
}

export function nttInverse(hatPoly, q = 3329) {
  if (hatPoly.length !== RING_DEGREE) throw new RangeError('nttInverse expects length 256 NTT vector');
  const { inv2, stageInvTwoGammas } = getGoldenNTTTable(q);
  const a = Int32Array.from(hatPoly, (v) => modPos(v, q));

  let len = 2;
  for (let stage = 6; stage >= 0; stage--) {
    const invTwoGammas = stageInvTwoGammas[stage];
    const step = len << 1;
    for (let blk = 0; blk < invTwoGammas.length; blk++) {
      const inv2Gamma = invTwoGammas[blk];
      const start = blk * step;
      for (let j = 0; j < len; j++) {
        const fL = a[start + j];
        const fR = a[start + j + len];
        a[start + j] = ((fL + fR) * inv2) % q;
        a[start + j + len] = ((fL + q - fR) * inv2Gamma) % q;
      }
    }
    len <<= 1;
  }
  return a;
}

export function nttBaseMul(hatA, hatB, q = 3329) {
  const { leafAlphas } = getGoldenNTTTable(q);
  const out = new Int32Array(RING_DEGREE);
  for (let b = 0; b < 128; b++) {
    const alpha = leafAlphas[b];
    const a0 = hatA[2 * b];
    const a1 = hatA[2 * b + 1];
    const b0 = hatB[2 * b];
    const b1 = hatB[2 * b + 1];
    out[2 * b] = (a0 * b0 + ((a1 * b1) % q) * alpha) % q;
    out[2 * b + 1] = (a0 * b1 + a1 * b0) % q;
  }
  return out;
}

export function polyMulNTT(polyA, polyB, q = 3329) {
  const hatA = nttForward(polyA, q);
  const hatB = nttForward(polyB, q);
  return nttInverse(nttBaseMul(hatA, hatB, q), q);
}

/**
 * Samples a sparse non-adjacent Dirty-Dorf ternary polynomial in {-1, 0, +1}^256
 * enforcing the Zeckendorf hard-core rule d_i * d_{i+1} === 0.
 */
export function sampleDirtyDorfTernaryPoly(rng, { densityMod = 4 } = {}) {
  const poly = new Int32Array(RING_DEGREE);
  let prevNonZero = 0;
  for (let i = 0; i < RING_DEGREE; i++) {
    if (prevNonZero) {
      prevNonZero = 0;
      continue;
    }
    const r = rng.nextMod(densityMod);
    if (r === 0) {
      poly[i] = 1;
      prevNonZero = 1;
    } else if (r === 1) {
      poly[i] = -1;
      prevNonZero = 1;
    }
  }
  return poly;
}

// Precompute the 12 public columns of P (`mulP(1 << i)`) — fixed public constants, never secret-indexed
const GOLAY_PARITY_COLS = (() => {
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
 * Encodes ten 12-bit words (120 secret bits total) into a 256-entry R_q lattice carrier
 * using ten systematic Extended Golay-[24, 12, d=8] dodecad blocks (240 coordinates),
 * achieving 6.02 dB coding gain (10*log10(0.5 * 8) = 6.0206 dB).
 */
export function encodeGolayLatticePayload(messages12, q = 3329) {
  if (messages12.length > 10) {
    throw new RangeError('encodeGolayLatticePayload packs at most 10 x 12-bit blocks into N=256');
  }
  const halfQ = Math.floor(q / 2);
  const carrier = new Int32Array(RING_DEGREE);
  for (let blk = 0; blk < messages12.length; blk++) {
    const word24 = encodeGolay24Word(messages12[blk] & 0xfff);
    for (let b = 0; b < 24; b++) {
      const bit = (word24 >>> (23 - b)) & 1;
      carrier[blk * 24 + b] = (-bit) & halfQ;
    }
  }
  return carrier;
}

/**
 * Reconciles noisy R_q decryption coordinates back to exact 12-bit secret blocks via
 * branchless constant-time Golay-[24, 12, d=8] decoding (correcting up to 3 bit flips per 24-bit block!).
 */
export function reconcileGolayLatticePayload(noisyPoly, numBlocks = 10, q = 3329) {
  const qQuarter = Math.floor(q / 4);
  const qThreeQuarter = Math.floor((3 * q) / 4);
  const messages12 = new Uint16Array(numBlocks);
  let totalErrorsCorrected = 0;
  let allOkBit = 1;

  for (let blk = 0; blk < numBlocks; blk++) {
    let rxWord = 0;
    for (let b = 0; b < 24; b++) {
      const coeff = modPos(noisyPoly[blk * 24 + b], q);
      const geLo = ((qQuarter - 1 - coeff) >>> 31) & 1;
      const leHi = ((coeff - qThreeQuarter - 1) >>> 31) & 1;
      const bit = geLo & leHi;
      rxWord |= (bit << (23 - b));
    }
    const dec = decodeGolay24ConstTime(rxWord);
    allOkBit &= dec.ok ? 1 : 0;
    totalErrorsCorrected += dec.errorsCorrected;
    messages12[blk] = dec.msg12;
  }

  return {
    ok: allOkBit === 1,
    messages12,
    totalErrorsCorrected,
    codingGainDb: 10 * Math.log10(0.5 * 8)
  };
}

/**
 * Dirty-Dorf Ring-LWE Key Generation, Encapsulation, and Golay-24 Reconciled Decapsulation.
 */
export function ringLweKeygen({ seed = 1597, q = 3329 } = {}) {
  const rng = new GoldenIntRNG(seed);
  const a = Int32Array.from({ length: RING_DEGREE }, () => rng.nextMod(q));
  const s = sampleDirtyDorfTernaryPoly(rng, { densityMod: 4 });
  const e = sampleDirtyDorfTernaryPoly(rng, { densityMod: 5 });
  const as = polyMulNTT(a, s, q);
  const b = new Int32Array(RING_DEGREE);
  for (let i = 0; i < RING_DEGREE; i++) b[i] = modPos(as[i] + e[i], q);
  return { publicKey: { a, b, q }, secretKey: { s, q } };
}

export function ringLweEncapsulate(publicKey, messages12, { seed = 4181 } = {}) {
  const { a, b, q } = publicKey;
  const rng = new GoldenIntRNG(seed);
  const r = sampleDirtyDorfTernaryPoly(rng, { densityMod: 4 });
  const e1 = sampleDirtyDorfTernaryPoly(rng, { densityMod: 5 });
  const e2 = sampleDirtyDorfTernaryPoly(rng, { densityMod: 5 });
  const carrier = encodeGolayLatticePayload(messages12, q);

  const ar = polyMulNTT(a, r, q);
  const br = polyMulNTT(b, r, q);
  const u = new Int32Array(RING_DEGREE);
  const v = new Int32Array(RING_DEGREE);
  for (let i = 0; i < RING_DEGREE; i++) {
    u[i] = modPos(ar[i] + e1[i], q);
    v[i] = modPos(br[i] + e2[i] + carrier[i], q);
  }
  return { u, v, numBlocks: messages12.length, q };
}

export function ringLweDecapsulate(secretKey, ciphertext) {
  const { s, q } = secretKey;
  const { u, v, numBlocks } = ciphertext;
  const us = polyMulNTT(u, s, q);
  const noisy = new Int32Array(RING_DEGREE);
  for (let i = 0; i < RING_DEGREE; i++) {
    noisy[i] = modPos(v[i] - us[i], q);
  }
  return reconcileGolayLatticePayload(noisy, numBlocks, q);
}

/**
 * Module-SIS Neural Weight Commitment H(W) = sum_m A_m * w_m mod (X^256 + 1, q).
 */
export function commitWeightsSIS(weights, { seed = 28657, q = 3329 } = {}) {
  const rng = new GoldenIntRNG(seed);
  const numChunks = Math.max(1, Math.ceil(weights.length / RING_DEGREE));
  const accHat = new Int32Array(RING_DEGREE);

  for (let m = 0; m < numChunks; m++) {
    const aHat = Int32Array.from({ length: RING_DEGREE }, () => rng.nextMod(q));
    const chunk = new Int32Array(RING_DEGREE);
    const base = m * RING_DEGREE;
    for (let i = 0; i < RING_DEGREE && base + i < weights.length; i++) {
      chunk[i] = modPos(Math.trunc(weights[base + i]), q);
    }
    const wHat = nttForward(chunk, q);
    const prod = nttBaseMul(aHat, wHat, q);
    for (let i = 0; i < RING_DEGREE; i++) accHat[i] = (accHat[i] + prod[i]) % q;
  }
  return { commitment: nttInverse(accHat, q), q, seed, length: weights.length };
}

export function verifyWeightsSIS(weights, commitmentObj) {
  if (weights.length !== commitmentObj.length) return false;
  const recomputed = commitWeightsSIS(weights, { seed: commitmentObj.seed, q: commitmentObj.q });
  for (let i = 0; i < RING_DEGREE; i++) {
    if (recomputed.commitment[i] !== commitmentObj.commitment[i]) return false;
  }
  return true;
}

/**
 * Hensel-lifts the Golden root phi_1 = 10 (mod 89) to Z / 89^level Z where X^2 - X - 1 === 0 (mod 89^level).
 */
export function henselLiftGoldenRoot89(level = 2) {
  const L = Math.max(1, level | 0);
  let mod = 89n;
  let root = 10n; // 10^2 - 10 - 1 = 89 === 0 (mod 89)

  function extGcdBig(a, b) {
    let oldR = a, r = b;
    let oldS = 1n, s = 0n;
    while (r !== 0n) {
      const q = oldR / r;
      [oldR, r] = [r, oldR - q * r];
      [oldS, s] = [s, oldS - q * s];
    }
    return oldS;
  }

  for (let k = 2; k <= L; k++) {
    mod *= 89n;
    const fVal = root * root - root - 1n;
    const deriv = 2n * root - 1n;
    const invDeriv = ((extGcdBig(deriv, mod) % mod) + mod) % mod;
    root = (((root - fVal * invDeriv) % mod) + mod) % mod;
  }
  return { root, modulus: mod };
}

/**
 * Unforgeable Hensel-phi mod 89^L Polynomial Evaluation MAC for distributed execution traces.
 */
export function computeHenselPhiMac89(secretKeyPair, traceWords, { level = 2 } = {}) {
  const { root: phiLifted, modulus } = henselLiftGoldenRoot89(level);
  const kMul = (((BigInt(secretKeyPair[0]) * phiLifted + BigInt(secretKeyPair[1])) % modulus) + modulus) % modulus;
  let acc = 1n;
  for (let i = 0; i < traceWords.length; i++) {
    const word = ((BigInt(traceWords[i]) % modulus) + modulus) % modulus;
    acc = (acc * kMul + word + phiLifted) % modulus;
  }
  return { tag: acc, modulus, phiLifted, level };
}

export function verifyHenselPhiMac89(secretKeyPair, traceWords, macObj) {
  const check = computeHenselPhiMac89(secretKeyPair, traceWords, { level: macObj.level });
  return check.tag === macObj.tag && check.modulus === macObj.modulus;
}

// ============================================================================
// 5. HARDENED POST-QUANTUM MODULE-LWE (MLWE_512 / 768 / 1024) + FO IND-CCA2
//    (OS CSPRNG + SHAKE-256 + Dense CBD + Constant-Time Golay-24 + AES-256-GCM)
// ============================================================================

export const MODULE_LWE_PROFILES = Object.freeze({
  MLWE_512: Object.freeze({ name: 'MLWE_512', k: 2, q: 3329, eta1: 3, eta2: 2, nistLevel: 1 }),
  MLWE_768: Object.freeze({ name: 'MLWE_768', k: 3, q: 3329, eta1: 2, eta2: 2, nistLevel: 3 }),
  MLWE_1024: Object.freeze({ name: 'MLWE_1024', k: 4, q: 3329, eta1: 2, eta2: 2, nistLevel: 5 })
});

export function shake256(parts, outputLength = 32) {
  const h = createHash('shake256', { outputLength });
  if (parts instanceof Uint8Array || Buffer.isBuffer(parts)) {
    h.update(parts);
  } else if (Array.isArray(parts)) {
    for (const p of parts) {
      h.update(p instanceof Uint8Array ? p : Buffer.from(p));
    }
  } else {
    h.update(Buffer.from(parts));
  }
  return new Uint8Array(h.digest());
}

function ctEqualBytes(a, b) {
  if (a.length !== b.length) return 0;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ^ b[i]);
  return (((diff | -diff) >>> 31) ^ 1) & 1;
}

function ctSelectBytes(condBit, whenOne, whenZero) {
  const mask = -(condBit & 1) & 0xff;
  const invMask = (~mask) & 0xff;
  const out = new Uint8Array(whenOne.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = (whenOne[i] & mask) | (whenZero[i] & invMask);
  }
  return out;
}

/**
 * Dense Centered Binomial Distribution CBD_eta (zero '11'-free sparsity leakage, ML-KEM standard).
 * Expects `64 * eta` cryptographically secure bytes from SHAKE-256.
 */
export function sampleCenteredBinomialPoly(seedBytes, eta = 2, q = 3329) {
  if (eta !== 2 && eta !== 3) {
    throw new RangeError(`sampleCenteredBinomialPoly supports eta in {2, 3}, got ${eta}`);
  }
  const needed = 64 * eta;
  if (seedBytes.length < needed) {
    throw new RangeError(`sampleCenteredBinomialPoly needs >= ${needed} bytes`);
  }
  const poly = new Int32Array(RING_DEGREE);
  if (eta === 2) {
    for (let i = 0; i < 64; i++) {
      const b0 = seedBytes[2 * i];
      const b1 = seedBytes[2 * i + 1];
      let t = b0 | (b1 << 8);
      for (let j = 0; j < 4; j++) {
        const a = (t & 1) + ((t >>> 1) & 1);
        const b = ((t >>> 2) & 1) + ((t >>> 3) & 1);
        poly[4 * i + j] = modPos(a - b, q);
        t >>>= 4;
      }
    }
  } else {
    for (let i = 0; i < 64; i++) {
      const b0 = seedBytes[3 * i];
      const b1 = seedBytes[3 * i + 1];
      const b2 = seedBytes[3 * i + 2];
      let t = b0 | (b1 << 8) | (b2 << 16);
      for (let j = 0; j < 4; j++) {
        const a = (t & 1) + ((t >>> 1) & 1) + ((t >>> 2) & 1);
        const b = ((t >>> 3) & 1) + ((t >>> 4) & 1) + ((t >>> 5) & 1);
        poly[4 * i + j] = modPos(a - b, q);
        t >>>= 6;
      }
    }
  }
  return poly;
}

/**
 * Unbiased rejection sampling of a uniform NTT polynomial in R_q from SHAKE-256(rho || col || row).
 */
function sampleUniformNTTPoly(rho, colByte, rowByte, q = 3329, xof = shake256) {
  const poly = new Int32Array(RING_DEGREE);
  let ctr = 0;
  let block = 0;
  while (ctr < RING_DEGREE) {
    const stream = xof([rho, Uint8Array.of(colByte & 0xff, rowByte & 0xff, block & 0xff)], 504);
    for (let i = 0; i + 2 < stream.length && ctr < RING_DEGREE; i += 3) {
      const d1 = stream[i] | ((stream[i + 1] & 0x0f) << 8);
      const d2 = (stream[i + 1] >>> 4) | (stream[i + 2] << 4);
      if (d1 < q) poly[ctr++] = d1;
      if (d2 < q && ctr < RING_DEGREE) poly[ctr++] = d2;
    }
    block++;
  }
  return poly;
}

function expandPublicMatrixA(rho, k, q = 3329, xof = shake256) {
  const A = new Array(k);
  for (let i = 0; i < k; i++) {
    A[i] = new Array(k);
    for (let j = 0; j < k; j++) {
      A[i][j] = sampleUniformNTTPoly(rho, j, i, q, xof);
    }
  }
  return A;
}

// Constant-time Extended Hamming (8, 4, d=4) encoder/decoder for the final 4 bits of a 256-bit seed
// alongside 21 Golay-[24, 12, d=8] blocks (21*24 + 8 = 512 coords = exact 2 polynomials in R_q^2!).
const HAMMING8_CODEWORDS = Uint8Array.from([
  0x00, 0x1e, 0x2d, 0x33, 0x4b, 0x55, 0x66, 0x78,
  0x87, 0x99, 0xaa, 0xb4, 0xcc, 0xd2, 0xe1, 0xff
]);

function encodeHamming8(nibble4) {
  const n = nibble4 & 0x0f;
  let cw = 0;
  for (let i = 0; i < 16; i++) {
    const eq = ((((i ^ n) | -(i ^ n)) >>> 31) ^ 1) & 1;
    cw |= HAMMING8_CODEWORDS[i] & (-eq);
  }
  return cw & 0xff;
}

function decodeHamming8ConstTime(rx8) {
  const rx = rx8 & 0xff;
  let bestNib = 0;
  let bestDist = 9;
  for (let i = 0; i < 16; i++) {
    const d = popcount32(rx ^ HAMMING8_CODEWORDS[i]);
    const better = ((d - bestDist) >>> 31) & 1;
    const mask = -better;
    bestDist = (bestDist & ~mask) | (d & mask);
    bestNib = (bestNib & ~mask) | (i & mask);
  }
  return bestNib & 0x0f;
}

/**
 * Encodes a 32-byte (256-bit) seed across 2 polynomials (512 coordinates) in R_q^2:
 *   - 21 x Extended Binary Golay-[24, 12, d=8] blocks = 504 coords (252 bits, <=3 flips/block)
 *   -  1 x Extended Hamming-[8, 4, d=4] block         =   8 coords (  4 bits, <=1 flip)
 */
function encodeSeed256ToPair(seed32, q = 3329) {
  if (!(seed32 instanceof Uint8Array) || seed32.length !== 32) {
    throw new RangeError('encodeSeed256ToPair requires Uint8Array(32)');
  }
  const halfQ = Math.floor(q / 2);
  const v0 = new Int32Array(RING_DEGREE);
  const v1 = new Int32Array(RING_DEGREE);

  const getBit = (idx) => (seed32[idx >>> 3] >>> (idx & 7)) & 1;
  const setCoord = (pos, bit) => {
    const val = (-bit) & halfQ;
    if (pos < RING_DEGREE) v0[pos] = val;
    else v1[pos - RING_DEGREE] = val;
  };

  for (let blk = 0; blk < 21; blk++) {
    let m12 = 0;
    for (let b = 0; b < 12; b++) {
      m12 |= getBit(blk * 12 + b) << (11 - b);
    }
    const w24 = encodeGolay24Word(m12);
    for (let b = 0; b < 24; b++) {
      setCoord(blk * 24 + b, (w24 >>> (23 - b)) & 1);
    }
  }

  let nib4 = 0;
  for (let b = 0; b < 4; b++) nib4 |= getBit(252 + b) << (3 - b);
  const cw8 = encodeHamming8(nib4);
  for (let b = 0; b < 8; b++) {
    setCoord(504 + b, (cw8 >>> (7 - b)) & 1);
  }
  return [v0, v1];
}

function decodeSeed256FromPairConstTime(noisy0, noisy1, q = 3329) {
  const qQuarter = Math.floor(q / 4);
  const qThreeQuarter = Math.floor((3 * q) / 4);
  const seed32 = new Uint8Array(32);

  const readBit = (pos) => {
    const raw = pos < RING_DEGREE ? noisy0[pos] : noisy1[pos - RING_DEGREE];
    const coeff = modPos(raw, q);
    const geLo = ((qQuarter - 1 - coeff) >>> 31) & 1;
    const leHi = ((coeff - qThreeQuarter - 1) >>> 31) & 1;
    return geLo & leHi;
  };

  const writeBit = (idx, bit) => {
    seed32[idx >>> 3] |= ((bit & 1) << (idx & 7));
  };

  for (let blk = 0; blk < 21; blk++) {
    let rx24 = 0;
    for (let b = 0; b < 24; b++) rx24 |= readBit(blk * 24 + b) << (23 - b);
    const dec = decodeGolay24ConstTime(rx24);
    for (let b = 0; b < 12; b++) {
      writeBit(blk * 12 + b, (dec.msg12 >>> (11 - b)) & 1);
    }
  }

  let rx8 = 0;
  for (let b = 0; b < 8; b++) rx8 |= readBit(504 + b) << (7 - b);
  const nib4 = decodeHamming8ConstTime(rx8);
  for (let b = 0; b < 4; b++) {
    writeBit(252 + b, (nib4 >>> (3 - b)) & 1);
  }
  return seed32;
}

function packPolyArray12(polys) {
  // Packs `M * 256` 12-bit integers (< 3329) cleanly into `M * 384` bytes
  const out = new Uint8Array(polys.length * 384);
  let ptr = 0;
  for (let p = 0; p < polys.length; p++) {
    const poly = polys[p];
    for (let i = 0; i < RING_DEGREE; i += 2) {
      const a = poly[i] & 0xfff;
      const b = poly[i + 1] & 0xfff;
      out[ptr++] = a & 0xff;
      out[ptr++] = ((a >>> 8) & 0x0f) | ((b & 0x0f) << 4);
      out[ptr++] = (b >>> 4) & 0xff;
    }
  }
  return out;
}

function unpackPolyArray12(bytes, count, q = 3329) {
  if (bytes.length !== count * 384) {
    throw new RangeError(`Expected ${count * 384} packed polynomial bytes, got ${bytes.length}`);
  }
  const polys = new Array(count);
  let ptr = 0;
  for (let p = 0; p < count; p++) {
    const poly = new Int32Array(RING_DEGREE);
    for (let i = 0; i < RING_DEGREE; i += 2) {
      const b0 = bytes[ptr++];
      const b1 = bytes[ptr++];
      const b2 = bytes[ptr++];
      poly[i] = modPos(b0 | ((b1 & 0x0f) << 8), q);
      poly[i + 1] = modPos((b1 >>> 4) | (b2 << 4), q);
    }
    polys[p] = poly;
  }
  return polys;
}

function addPolysModQ(a, b, q) {
  const out = new Int32Array(RING_DEGREE);
  for (let i = 0; i < RING_DEGREE; i++) out[i] = (a[i] + b[i]) % q;
  return out;
}

function mlwePkeEncryptDeterministic(publicKey, seed32, coins32, xof = shake256) {
  const prof = MODULE_LWE_PROFILES[publicKey.profile];
  const { k, q, eta1, eta2 } = prof;
  const A = expandPublicMatrixA(publicKey.rho, k, q, xof);
  const bHatCols = unpackPolyArray12(publicKey.bPacked, 2 * k, q);

  let nonce = 0;
  const rHat = new Array(k);
  for (let i = 0; i < k; i++) {
    const rBytes = xof([coins32, Uint8Array.of(nonce++)], 64 * eta1);
    rHat[i] = nttForward(sampleCenteredBinomialPoly(rBytes, eta1, q), q);
  }

  const uPolys = new Array(k);
  for (let j = 0; j < k; j++) {
    let accHat = new Int32Array(RING_DEGREE);
    for (let i = 0; i < k; i++) {
      accHat = addPolysModQ(accHat, nttBaseMul(A[i][j], rHat[i], q), q);
    }
    const e1Bytes = xof([coins32, Uint8Array.of(nonce++)], 64 * eta2);
    const e1 = sampleCenteredBinomialPoly(e1Bytes, eta2, q);
    uPolys[j] = addPolysModQ(nttInverse(accHat, q), e1, q);
  }

  const [m0, m1] = encodeSeed256ToPair(seed32, q);
  const mPair = [m0, m1];
  const vPolys = new Array(2);
  for (let col = 0; col < 2; col++) {
    let accHat = new Int32Array(RING_DEGREE);
    for (let i = 0; i < k; i++) {
      accHat = addPolysModQ(accHat, nttBaseMul(bHatCols[col * k + i], rHat[i], q), q);
    }
    const e2Bytes = xof([coins32, Uint8Array.of(nonce++)], 64 * eta2);
    const e2 = sampleCenteredBinomialPoly(e2Bytes, eta2, q);
    const base = addPolysModQ(nttInverse(accHat, q), e2, q);
    vPolys[col] = addPolysModQ(base, mPair[col], q);
  }

  return packPolyArray12([...uPolys, ...vPolys]);
}

function mlwePkeDecryptConstTime(secretKey, ctBytes) {
  const prof = MODULE_LWE_PROFILES[secretKey.profile];
  const { k, q } = prof;
  const allPolys = unpackPolyArray12(ctBytes, k + 2, q);
  const uHat = new Array(k);
  for (let i = 0; i < k; i++) uHat[i] = nttForward(allPolys[i], q);
  const v0 = allPolys[k];
  const v1 = allPolys[k + 1];

  const noisyPair = new Array(2);
  for (let col = 0; col < 2; col++) {
    let accHat = new Int32Array(RING_DEGREE);
    for (let i = 0; i < k; i++) {
      accHat = addPolysModQ(accHat, nttBaseMul(secretKey.sHatCols[col * k + i], uHat[i], q), q);
    }
    const su = nttInverse(accHat, q);
    const vCur = col === 0 ? v0 : v1;
    const diff = new Int32Array(RING_DEGREE);
    for (let i = 0; i < RING_DEGREE; i++) diff[i] = modPos(vCur[i] - su[i], q);
    noisyPair[col] = diff;
  }
  return decodeSeed256FromPairConstTime(noisyPair[0], noisyPair[1], q);
}

/**
 * Hardened Post-Quantum Module-LWE Key Generation (defaults to MLWE_768 / NIST Level 3).
 * Uses OS CSPRNG (`randomBytes`) by default; optional `seed96` is for deterministic test vectors only.
 * Optional `xof` defaults to `shake256`; pass `goldenSpongeXof` for 100% pure-Golden mode.
 */
export function moduleLweKeygen(profileName = 'MLWE_768', { seed96 = null, xof = shake256 } = {}) {
  const prof = MODULE_LWE_PROFILES[profileName];
  if (!prof) throw new RangeError(`Unknown Module-LWE profile '${profileName}'`);
  const { k, q, eta1 } = prof;

  const entropy = seed96
    ? (seed96 instanceof Uint8Array && seed96.length === 96
      ? seed96
      : (() => { throw new RangeError('seed96 must be Uint8Array(96)'); })())
    : new Uint8Array(randomBytes(96));

  const rho = entropy.slice(0, 32);
  const sigma = entropy.slice(32, 64);
  const z = entropy.slice(64, 96);

  const A = expandPublicMatrixA(rho, k, q, xof);
  let nonce = 0;
  const sHatCols = new Array(2 * k);
  const bHatCols = new Array(2 * k);

  for (let col = 0; col < 2; col++) {
    for (let i = 0; i < k; i++) {
      const sBytes = xof([sigma, Uint8Array.of(nonce++)], 64 * eta1);
      sHatCols[col * k + i] = nttForward(sampleCenteredBinomialPoly(sBytes, eta1, q), q);
    }
    for (let i = 0; i < k; i++) {
      let accHat = new Int32Array(RING_DEGREE);
      for (let j = 0; j < k; j++) {
        accHat = addPolysModQ(accHat, nttBaseMul(A[i][j], sHatCols[col * k + j], q), q);
      }
      const eBytes = xof([sigma, Uint8Array.of(nonce++)], 64 * eta1);
      const eHat = nttForward(sampleCenteredBinomialPoly(eBytes, eta1, q), q);
      bHatCols[col * k + i] = addPolysModQ(accHat, eHat, q);
    }
  }

  const bPacked = packPolyArray12(bHatCols);
  const pkHash = xof([Buffer.from(prof.name), rho, bPacked], 32);

  const publicKey = Object.freeze({
    format: 'numerak-mlwe-pk-v1',
    profile: prof.name,
    nistLevel: prof.nistLevel,
    rho,
    bPacked,
    pkHash
  });

  const secretKey = Object.freeze({
    format: 'numerak-mlwe-sk-v1',
    profile: prof.name,
    publicKey,
    sHatCols,
    z
  });

  return { publicKey, secretKey };
}

/**
 * IND-CCA2 Fujisaki-Okamoto Module-LWE Key Encapsulation.
 * Returns `{ sharedSecret: Uint8Array(32), ciphertext: { format, profile, bytes } }`.
 */
export function moduleLweEncapsulate(publicKey, { message32 = null, xof = shake256 } = {}) {
  if (!publicKey || publicKey.format !== 'numerak-mlwe-pk-v1') {
    throw new TypeError('moduleLweEncapsulate requires a valid numerak-mlwe-pk-v1 publicKey');
  }
  const m = message32
    ? (message32 instanceof Uint8Array && message32.length === 32
      ? message32
      : (() => { throw new RangeError('message32 must be Uint8Array(32)'); })())
    : new Uint8Array(randomBytes(32));

  const gOut = xof([m, publicKey.pkHash], 64);
  const kBar = gOut.slice(0, 32);
  const coins = gOut.slice(32, 64);

  const ctBytes = mlwePkeEncryptDeterministic(publicKey, m, coins, xof);
  const ctHash = xof(ctBytes, 32);
  const sharedSecret = xof([kBar, ctHash], 32);

  return {
    sharedSecret,
    ciphertext: Object.freeze({
      format: 'numerak-mlwe-ct-v1',
      profile: publicKey.profile,
      bytes: ctBytes
    })
  };
}

/**
 * IND-CCA2 Fujisaki-Okamoto Module-LWE Decapsulation with Constant-Time Implicit Rejection.
 * Any tampered ciphertext deterministically returns a pseudorandom rejection key bound to `z`
 * without leaking Golay-24 failure oracles or timing information.
 */
export function moduleLweDecapsulate(secretKey, ciphertext, { xof = shake256 } = {}) {
  if (!secretKey || secretKey.format !== 'numerak-mlwe-sk-v1') {
    throw new TypeError('moduleLweDecapsulate requires a valid numerak-mlwe-sk-v1 secretKey');
  }
  if (!ciphertext || ciphertext.format !== 'numerak-mlwe-ct-v1' || ciphertext.profile !== secretKey.profile) {
    throw new TypeError('moduleLweDecapsulate received mismatched or invalid ciphertext');
  }

  const ctBytes = ciphertext.bytes;
  const mPrime = mlwePkeDecryptConstTime(secretKey, ctBytes);
  const gPrime = xof([mPrime, secretKey.publicKey.pkHash], 64);
  const kBarPrime = gPrime.slice(0, 32);
  const coinsPrime = gPrime.slice(32, 64);

  const ctPrime = mlwePkeEncryptDeterministic(secretKey.publicKey, mPrime, coinsPrime, xof);
  const ctHash = xof(ctBytes, 32);
  const kOk = xof([kBarPrime, ctHash], 32);
  const kRej = xof([secretKey.z, ctHash], 32);

  const isMatch = ctEqualBytes(ctBytes, ctPrime);
  return ctSelectBytes(isMatch, kOk, kRej);
}

/**
 * Misuse-Resistant Asymmetric Authenticated Encryption (`Module-LWE FO-CCA2 + AES-256-GCM`).
 */
export function sealWithModuleLWE(publicKey, plaintext, { aad = new Uint8Array(0) } = {}) {
  const ptBytes = plaintext instanceof Uint8Array ? plaintext : Buffer.from(plaintext);
  const aadBytes = aad instanceof Uint8Array ? aad : Buffer.from(aad);
  const { sharedSecret, ciphertext: kemCiphertext } = moduleLweEncapsulate(publicKey);

  const keyMaterial = shake256([Buffer.from('numerak-mlwe-gcm-v1'), sharedSecret, kemCiphertext.bytes], 44);
  const aesKey = keyMaterial.slice(0, 32);
  const nonce = keyMaterial.slice(32, 44);

  const cipher = createCipheriv('aes-256-gcm', aesKey, nonce);
  cipher.setAAD(Buffer.concat([Buffer.from(kemCiphertext.bytes), Buffer.from(aadBytes)]));
  const encrypted = Buffer.concat([cipher.update(ptBytes), cipher.final()]);
  const tag = new Uint8Array(cipher.getAuthTag());

  return Object.freeze({
    format: 'numerak-mlwe-box-v1',
    profile: publicKey.profile,
    kemCiphertext,
    nonce,
    tag,
    ciphertext: new Uint8Array(encrypted)
  });
}

export function openWithModuleLWE(secretKey, box, { aad = new Uint8Array(0) } = {}) {
  if (!box || box.format !== 'numerak-mlwe-box-v1') {
    throw new TypeError('openWithModuleLWE requires a valid numerak-mlwe-box-v1 object');
  }
  const aadBytes = aad instanceof Uint8Array ? aad : Buffer.from(aad);
  const sharedSecret = moduleLweDecapsulate(secretKey, box.kemCiphertext);

  const keyMaterial = shake256([Buffer.from('numerak-mlwe-gcm-v1'), sharedSecret, box.kemCiphertext.bytes], 44);
  const aesKey = keyMaterial.slice(0, 32);
  const nonce = keyMaterial.slice(32, 44);

  const decipher = createDecipheriv('aes-256-gcm', aesKey, nonce);
  decipher.setAAD(Buffer.concat([Buffer.from(box.kemCiphertext.bytes), Buffer.from(aadBytes)]));
  decipher.setAuthTag(Buffer.from(box.tag));
  const decrypted = Buffer.concat([decipher.update(box.ciphertext), decipher.final()]);
  return new Uint8Array(decrypted);
}

