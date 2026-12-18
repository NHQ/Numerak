/**
 * GoldenFHEMinimal.js — Bare-Minimal Pure-JS Homomorphic Encryption Bootstrap (`0` bytes WGSL)
 *
 * Designed for Mobile Pure-JS Bootstraps, Edge Workers, and Browser/Desktop Parity:
 *  - 2-Limb 60-Bit Golden-Split Proth RNS Ring `R_Q = Z_Q[X]/(X^256 + 1)`
 *    (`Q_0 = 1073479681`, `Q_1 = 1073217537`, `Q = Q_0 * Q_1 ~ 2^60`, `T = 65537`).
 *  - 5-Prime 150-Bit Exact Negacyclic NTT Tensor (`N = 256`, pure 30-bit `u32` butterflies)
 *    + 4-Digit Base-32768 (`2^15`) Gadget Relinearization (`16 KB` RelinKey, `4 KB` Ciphertexts).
 *  - Supports Public-Key Encryption (`pk`), Symmetric Encryption (`sk`), Depth-0 `add`/`sub`/`scale`,
 *    Depth-1 & Depth-2 `mul`/`square`/`evalPoly` (`> 26` bits noise margin after `mul`),
 *    Encrypted Bidirectional UTF-16/UTF-8 Chat + Homomorphic In-Transit Transforms,
 *    and 28-byte Lucas-Prime `F_{L_313}` Verifiable Execution Receipts.
 *  - Strictly zero WGSL strings, zero `deep_learning/*`, and zero `node:*` imports.
 */

import {
  goldenRandomBytes,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenSpongeKDF,
  computeGoldenLucasMac,
  ctEqualBytes
} from './GoldenRandom.js';

export const MIN_FHE_N = 256;
export const MIN_FHE_T = 65537; // Fermat prime 2^16 + 1 -> exact signed [-32768, +32768] per slot
export const MIN_FHE_PRIMES = Object.freeze([
  1073479681, // Q_0 = 0x3ffc0001 (=== 1 mod 5, 8192 | q-1)
  1073643521, // Q_1 = 0x3ffe8001 (=== 1 mod 5, 8192 | q-1)
  1073430529, // P_0 = 0x3ffb4001 (=== 4 mod 5, 8192 | q-1)
  1073233921, // P_1 = 0x3ff84001 (=== 1 mod 5, 8192 | q-1)
  1073184769  // P_2 = 0x3ff78001 (=== 4 mod 5, 8192 | q-1)
]);

export const MIN_FHE_Q0 = MIN_FHE_PRIMES[0];
export const MIN_FHE_Q1 = MIN_FHE_PRIMES[1];
export const MIN_FHE_Q_BIG = BigInt(MIN_FHE_Q0) * BigInt(MIN_FHE_Q1);
export const MIN_FHE_HALF_Q_BIG = MIN_FHE_Q_BIG >> 1n;
export const MIN_FHE_DELTA_BIG = MIN_FHE_Q_BIG / BigInt(MIN_FHE_T);
export const MIN_FHE_GADGET_BITS = 10;
export const MIN_FHE_GADGET_BASE = 1 << MIN_FHE_GADGET_BITS; // 1024
export const MIN_FHE_GADGET_DIGITS = 6; // 1024^6 = 2^60 > Q

const T_BIG = BigInt(MIN_FHE_T);
const HALF_T = MIN_FHE_T >> 1;

export function minFheMulMod30(a, b, p) {
  return Number((BigInt(a >>> 0) * BigInt(b >>> 0)) % BigInt(p >>> 0)) >>> 0;
}

function powMod30(base, exp, mod) {
  let res = 1n;
  let b = BigInt(base >>> 0) % BigInt(mod >>> 0);
  let e = BigInt(exp);
  const m = BigInt(mod >>> 0);
  while (e > 0n) {
    if (e & 1n) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return Number(res) >>> 0;
}

function findPrimitive2NRoot(p, N) {
  const twoN = 2 * N;
  const exp = (p - 1) / twoN;
  for (let g = 3; g < 100; g++) {
    if (powMod30(g, (p - 1) / 2, p) !== p - 1) continue;
    const psi = powMod30(g, exp, p);
    if (powMod30(psi, N, p) === p - 1) return psi;
  }
  throw new Error(`Failed to find 2N root for p=${p}`);
}

function bitReverse(v, bits) {
  let r = 0;
  for (let i = 0; i < bits; i++) {
    r = (r << 1) | ((v >>> i) & 1);
  }
  return r;
}

// Precompute negacyclic NTT tables (Cooley-Tukey forward, Gentleman-Sande inverse) for all 5 primes
export const MIN_FHE_NTT_TABLES = MIN_FHE_PRIMES.map((p) => {
  const N = MIN_FHE_N;
  const logN = 8;
  const psi = findPrimitive2NRoot(p, N);
  const psiInv = powMod30(psi, p - 2, p);
  const nInv = powMod30(N, p - 2, p);

  const psiPow = new Uint32Array(N);
  const psiInvPow = new Uint32Array(N);
  psiPow[0] = 1;
  psiInvPow[0] = 1;
  for (let i = 1; i < N; i++) {
    psiPow[i] = minFheMulMod30(psiPow[i - 1], psi, p);
    psiInvPow[i] = minFheMulMod30(psiInvPow[i - 1], psiInv, p);
  }

  const fwdTwiddles = new Uint32Array(N);
  const invTwiddles = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const br = bitReverse(i, logN);
    fwdTwiddles[i] = psiPow[br];
    invTwiddles[i] = psiInvPow[br];
  }

  return Object.freeze({ p, psi, psiInv, nInv, psiPow, psiInvPow, fwdTwiddles, invTwiddles });
});

// Precomputed Garner constants for 2-limb Q and 5-limb Q*P
const INV_Q0_MOD_Q1 = powMod30(MIN_FHE_Q0 % MIN_FHE_Q1, MIN_FHE_Q1 - 2, MIN_FHE_Q1);
const GARNER5_INV = (() => {
  const tbl = Array.from({ length: 5 }, () => new Uint32Array(5));
  for (let i = 0; i < 5; i++) {
    const pi = MIN_FHE_PRIMES[i];
    for (let j = i + 1; j < 5; j++) {
      const pj = MIN_FHE_PRIMES[j];
      tbl[i][j] = powMod30(pi % pj, pj - 2, pj);
    }
  }
  return tbl;
})();
const GARNER5_PROD = (() => {
  const prods = [1n];
  for (let i = 0; i < 4; i++) prods.push(prods[i] * BigInt(MIN_FHE_PRIMES[i]));
  return prods;
})();
const M5_TOTAL_BIG = MIN_FHE_PRIMES.reduce((acc, p) => acc * BigInt(p), 1n);
const M5_HALF_BIG = M5_TOTAL_BIG >> 1n;

/**
 * Exact 256-point negacyclic forward NTT (Harvey / Cooley-Tukey butterfly).
 */
export function minFheNttForward(poly, primeIdx = 0) {
  const { p, fwdTwiddles } = MIN_FHE_NTT_TABLES[primeIdx];
  const N = MIN_FHE_N;
  const a = new Uint32Array(poly);
  let t = N;
  for (let m = 1; m < N; m <<= 1) {
    t >>= 1;
    for (let i = 0; i < m; i++) {
      const j1 = 2 * i * t;
      const j2 = j1 + t;
      const S = fwdTwiddles[m + i];
      for (let j = j1; j < j2; j++) {
        const U = a[j];
        const V = minFheMulMod30(a[j + t], S, p);
        const sum = U + V;
        a[j] = sum >= p ? sum - p : sum;
        a[j + t] = U >= V ? U - V : U + p - V;
      }
    }
  }
  return a;
}

/**
 * Exact 256-point negacyclic inverse NTT (Gentleman-Sande butterfly).
 */
export function minFheNttInverse(hatPoly, primeIdx = 0) {
  const { p, invTwiddles, nInv } = MIN_FHE_NTT_TABLES[primeIdx];
  const N = MIN_FHE_N;
  const a = new Uint32Array(hatPoly);
  let t = 1;
  for (let m = N >> 1; m >= 1; m >>= 1) {
    let j1 = 0;
    for (let i = 0; i < m; i++) {
      const j2 = j1 + t;
      const S = invTwiddles[m + i];
      for (let j = j1; j < j2; j++) {
        const U = a[j];
        const V = a[j + t];
        const sum = U + V;
        a[j] = sum >= p ? sum - p : sum;
        const diff = U >= V ? U - V : U + p - V;
        a[j + t] = minFheMulMod30(diff, S, p);
      }
      j1 += 2 * t;
    }
    t <<= 1;
  }
  for (let i = 0; i < N; i++) {
    a[i] = minFheMulMod30(a[i], nInv, p);
  }
  return a;
}

function crt2SignedBig(r0, r1) {
  let diff = (r1 | 0) - ((r0 % MIN_FHE_Q1) | 0);
  if (diff < 0) diff += MIN_FHE_Q1;
  const u = minFheMulMod30(diff >>> 0, INV_Q0_MOD_Q1, MIN_FHE_Q1);
  let x = BigInt(r0 >>> 0) + BigInt(u) * BigInt(MIN_FHE_Q0);
  if (x > MIN_FHE_HALF_Q_BIG) x -= MIN_FHE_Q_BIG;
  return x;
}

function crt5SignedBig(r0, r1, r2, r3, r4) {
  const d = [r0 >>> 0, r1 >>> 0, r2 >>> 0, r3 >>> 0, r4 >>> 0];
  for (let i = 0; i < 5; i++) {
    const di = d[i];
    for (let j = i + 1; j < 5; j++) {
      const pj = MIN_FHE_PRIMES[j];
      let diff = (d[j] | 0) - ((di % pj) | 0);
      if (diff < 0) diff += pj;
      d[j] = minFheMulMod30(diff >>> 0, GARNER5_INV[i][j], pj);
    }
  }
  let val = 0n;
  for (let i = 0; i < 5; i++) val += BigInt(d[i]) * GARNER5_PROD[i];
  if (val > M5_HALF_BIG) val -= M5_TOTAL_BIG;
  return val;
}

function bigModPos(v, mBig) {
  const r = v % mBig;
  return r < 0n ? r + mBig : r;
}

function sampleTernaryPoly(seedBytes, domain) {
  const raw = goldenSpongeXof([seedBytes, domain], MIN_FHE_N);
  const s = new Int8Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    const v = raw[i] & 3;
    s[i] = v === 0 ? 1 : (v === 1 ? -1 : 0);
  }
  return s;
}

function sampleCbd2Poly(seedBytes, domain) {
  const raw = goldenSpongeXof([seedBytes, domain], MIN_FHE_N);
  const e = new Int8Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    const b = raw[i];
    const pos = (b & 1) + ((b >>> 1) & 1);
    const neg = ((b >>> 2) & 1) + ((b >>> 3) & 1);
    e[i] = pos - neg;
  }
  return e;
}

function sampleUniformLimbs2(seedBytes, domain) {
  const raw = goldenSpongeXof([seedBytes, domain], MIN_FHE_N * 8);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const a0 = new Uint32Array(MIN_FHE_N);
  const a1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    a0[i] = dv.getUint32(i * 8, true) % MIN_FHE_Q0;
    a1[i] = dv.getUint32(i * 8 + 4, true) % MIN_FHE_Q1;
  }
  return [a0, a1];
}

function signedPolyToLimbs2(signedArr) {
  const p0 = new Uint32Array(MIN_FHE_N);
  const p1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    const v = signedArr[i];
    p0[i] = v >= 0 ? v : (MIN_FHE_Q0 + v);
    p1[i] = v >= 0 ? v : (MIN_FHE_Q1 + v);
  }
  return [p0, p1];
}

function polyAdd2(a, b) {
  const out0 = new Uint32Array(MIN_FHE_N);
  const out1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    const s0 = a[0][i] + b[0][i];
    out0[i] = s0 >= MIN_FHE_Q0 ? s0 - MIN_FHE_Q0 : s0;
    const s1 = a[1][i] + b[1][i];
    out1[i] = s1 >= MIN_FHE_Q1 ? s1 - MIN_FHE_Q1 : s1;
  }
  return [out0, out1];
}

function polySub2(a, b) {
  const out0 = new Uint32Array(MIN_FHE_N);
  const out1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    const u0 = a[0][i], v0 = b[0][i];
    out0[i] = u0 >= v0 ? u0 - v0 : u0 + MIN_FHE_Q0 - v0;
    const u1 = a[1][i], v1 = b[1][i];
    out1[i] = u1 >= v1 ? u1 - v1 : u1 + MIN_FHE_Q1 - v1;
  }
  return [out0, out1];
}

function polyNeg2(a) {
  const out0 = new Uint32Array(MIN_FHE_N);
  const out1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    out0[i] = a[0][i] === 0 ? 0 : MIN_FHE_Q0 - a[0][i];
    out1[i] = a[1][i] === 0 ? 0 : MIN_FHE_Q1 - a[1][i];
  }
  return [out0, out1];
}

function polyMulHat2(aLimbs, sHat) {
  const out = [null, null];
  for (let l = 0; l < 2; l++) {
    const p = MIN_FHE_PRIMES[l];
    const aHat = minFheNttForward(aLimbs[l], l);
    for (let i = 0; i < MIN_FHE_N; i++) {
      aHat[i] = minFheMulMod30(aHat[i], sHat[l][i], p);
    }
    out[l] = minFheNttInverse(aHat, l);
  }
  return out;
}

/**
 * Generates a complete Bare-Minimal FHE keyset (`secretKey`, `publicKey`, `relinKey`, `receiptKey32`).
 */
export function minFheKeygen({ seed32 = null } = {}) {
  const masterSeed = seed32 instanceof Uint8Array && seed32.length === 32
    ? seed32
    : goldenRandomBytes(32);

  const sSigned = sampleTernaryPoly(masterSeed, 'numerak-min-fhe-sk-v1');
  const sLimbs = signedPolyToLimbs2(sSigned);
  const sHat = [minFheNttForward(sLimbs[0], 0), minFheNttForward(sLimbs[1], 1)];

  // Public Key: b_pk = -(a_pk * s) + e_pk (mod Q) so b_pk + a_pk * s = e_pk
  const pkA = sampleUniformLimbs2(masterSeed, 'numerak-min-fhe-pk-a-v1');
  const pkE = signedPolyToLimbs2(sampleCbd2Poly(masterSeed, 'numerak-min-fhe-pk-e-v1'));
  const aTimesS = polyMulHat2(pkA, sHat);
  const pkB = polySub2(pkE, aTimesS);

  // Compute s^2 in R_Q
  const s2Hat0 = new Uint32Array(MIN_FHE_N);
  const s2Hat1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    s2Hat0[i] = minFheMulMod30(sHat[0][i], sHat[0][i], MIN_FHE_Q0);
    s2Hat1[i] = minFheMulMod30(sHat[1][i], sHat[1][i], MIN_FHE_Q1);
  }
  const s2Limbs = [minFheNttInverse(s2Hat0, 0), minFheNttInverse(s2Hat1, 1)];

  // 4-Digit Base-2^15 Gadget Relinearization Key in NTT domain:
  // b_d + a_d * s = e_d + B^d * s^2 (mod Q)
  const rlkAHat = [];
  const rlkBHat = [];
  for (let d = 0; d < MIN_FHE_GADGET_DIGITS; d++) {
    const scaleBig = 1n << BigInt(d * MIN_FHE_GADGET_BITS);
    const s0 = Number(scaleBig % BigInt(MIN_FHE_Q0)) >>> 0;
    const s1 = Number(scaleBig % BigInt(MIN_FHE_Q1)) >>> 0;
    const aD = sampleUniformLimbs2(masterSeed, `numerak-min-fhe-rlk-a-${d}`);
    const eD = signedPolyToLimbs2(sampleCbd2Poly(masterSeed, `numerak-min-fhe-rlk-e-${d}`));
    const asD = polyMulHat2(aD, sHat);
    const bMinusAs = polySub2(eD, asD);

    const b0 = new Uint32Array(MIN_FHE_N);
    const b1 = new Uint32Array(MIN_FHE_N);
    for (let i = 0; i < MIN_FHE_N; i++) {
      b0[i] = (bMinusAs[0][i] + minFheMulMod30(s2Limbs[0][i], s0, MIN_FHE_Q0)) % MIN_FHE_Q0;
      b1[i] = (bMinusAs[1][i] + minFheMulMod30(s2Limbs[1][i], s1, MIN_FHE_Q1)) % MIN_FHE_Q1;
    }
    rlkAHat.push([minFheNttForward(aD[0], 0), minFheNttForward(aD[1], 1)]);
    rlkBHat.push([minFheNttForward(b0, 0), minFheNttForward(b1, 1)]);
  }

  const receiptKey32 = goldenSpongeKDF(masterSeed, new Uint8Array([13, 8, 21, 5]), 'numerak-min-fhe-receipt-v1', 32);

  const secretKey = Object.freeze({
    format: 'numerak-min-fhe-sk-v1',
    sSigned,
    sLimbs,
    sHat
  });
  const publicKey = Object.freeze({
    format: 'numerak-min-fhe-pk-v1',
    a: pkA,
    b: pkB,
    aHat: [minFheNttForward(pkA[0], 0), minFheNttForward(pkA[1], 1)],
    bHat: [minFheNttForward(pkB[0], 0), minFheNttForward(pkB[1], 1)]
  });
  const relinKey = Object.freeze({
    format: 'numerak-min-fhe-rlk-v1',
    aHat: rlkAHat,
    bHat: rlkBHat
  });

  return { secretKey, publicKey, relinKey, receiptKey32 };
}

function encodePlainPolyModT(values, scale = 1) {
  const mPoly = new Uint32Array(MIN_FHE_N);
  const len = Math.min(MIN_FHE_N, values.length);
  for (let i = 0; i < len; i++) {
    const scaled = Math.round(Number(values[i]) * scale);
    let modT = scaled % MIN_FHE_T;
    if (modT < 0) modT += MIN_FHE_T;
    mPoly[i] = modT >>> 0;
  }
  return mPoly;
}

function deltaScalePlainLimbs(mPoly) {
  const d0 = new Uint32Array(MIN_FHE_N);
  const d1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    const dm = MIN_FHE_DELTA_BIG * BigInt(mPoly[i]);
    d0[i] = Number(dm % BigInt(MIN_FHE_Q0)) >>> 0;
    d1[i] = Number(dm % BigInt(MIN_FHE_Q1)) >>> 0;
  }
  return [d0, d1];
}

/**
 * Encrypts a polynomial of up to 256 values (using either `publicKey` OR `secretKey`).
 */
export function minFheEncryptVector(key, values, { scale = 1, coins32 = null } = {}) {
  const seed = coins32 instanceof Uint8Array && coins32.length === 32 ? coins32 : goldenRandomBytes(32);
  const mPoly = encodePlainPolyModT(values, scale);
  const dmLimbs = deltaScalePlainLimbs(mPoly);

  if (key && key.format === 'numerak-min-fhe-sk-v1') {
    const a = sampleUniformLimbs2(seed, 'min-fhe-enc-sk-a');
    const e = signedPolyToLimbs2(sampleCbd2Poly(seed, 'min-fhe-enc-sk-e'));
    const as = polyMulHat2(a, key.sHat);
    const b = polyAdd2(polySub2(e, as), dmLimbs);
    return Object.freeze({ format: 'numerak-min-fhe-ct-v1', a, b, scale, mulDepth: 0 });
  }

  if (key && key.format === 'numerak-min-fhe-pk-v1') {
    const uLimbs = signedPolyToLimbs2(sampleTernaryPoly(seed, 'min-fhe-enc-pk-u'));
    const e1 = signedPolyToLimbs2(sampleCbd2Poly(seed, 'min-fhe-enc-pk-e1'));
    const e2 = signedPolyToLimbs2(sampleCbd2Poly(seed, 'min-fhe-enc-pk-e2'));
    const uHat = [minFheNttForward(uLimbs[0], 0), minFheNttForward(uLimbs[1], 1)];

    const au = [new Uint32Array(MIN_FHE_N), new Uint32Array(MIN_FHE_N)];
    const bu = [new Uint32Array(MIN_FHE_N), new Uint32Array(MIN_FHE_N)];
    for (let l = 0; l < 2; l++) {
      const p = MIN_FHE_PRIMES[l];
      for (let i = 0; i < MIN_FHE_N; i++) {
        au[l][i] = minFheMulMod30(key.aHat[l][i], uHat[l][i], p);
        bu[l][i] = minFheMulMod30(key.bHat[l][i], uHat[l][i], p);
      }
      au[l] = minFheNttInverse(au[l], l);
      bu[l] = minFheNttInverse(bu[l], l);
    }
    const a = polyAdd2(au, e1);
    const b = polyAdd2(polyAdd2(bu, e2), dmLimbs);
    return Object.freeze({ format: 'numerak-min-fhe-ct-v1', a, b, scale, mulDepth: 0 });
  }

  throw new TypeError('minFheEncryptVector expects a valid publicKey or secretKey');
}

export function minFheEncryptScalar(key, value, { scale = 1, coins32 = null } = {}) {
  return minFheEncryptVector(key, [value], { scale, coins32 });
}

/**
 * Decrypts a ciphertext vector and also measures exact remaining noise budget in bits.
 */
export function minFheDecryptVectorWithTelemetry(secretKey, ct, { count = MIN_FHE_N } = {}) {
  if (!secretKey || secretKey.format !== 'numerak-min-fhe-sk-v1') {
    throw new TypeError('minFheDecryptVectorWithTelemetry requires secretKey');
  }
  const as = polyMulHat2(ct.a, secretKey.sHat);
  const phase = polyAdd2(ct.b, as);
  const scale = ct.scale || 1;

  const values = new Float64Array(count);
  const rawModT = new Int32Array(count);
  let maxNoiseAbs = 0n;

  for (let i = 0; i < count; i++) {
    const vSigned = crt2SignedBig(phase[0][i], phase[1][i]);
    const vPos = vSigned < 0n ? vSigned + MIN_FHE_Q_BIG : vSigned;
    const mSlot = Number(((T_BIG * vPos + MIN_FHE_HALF_Q_BIG) / MIN_FHE_Q_BIG) % T_BIG);

    // Measure exact noise distance |vSigned - round_center|
    const idealPos = (MIN_FHE_DELTA_BIG * BigInt(mSlot)) % MIN_FHE_Q_BIG;
    let err = vPos - idealPos;
    if (err > MIN_FHE_HALF_Q_BIG) err -= MIN_FHE_Q_BIG;
    if (err < -MIN_FHE_HALF_Q_BIG) err += MIN_FHE_Q_BIG;
    const absErr = err < 0n ? -err : err;
    if (absErr > maxNoiseAbs) maxNoiseAbs = absErr;

    const centered = mSlot > HALF_T ? mSlot - MIN_FHE_T : mSlot;
    rawModT[i] = centered;
    values[i] = centered / scale;
  }

  const maxAllowed = MIN_FHE_DELTA_BIG >> 1n;
  const ratioBits = maxNoiseAbs === 0n
    ? 43
    : Math.max(0, (maxAllowed.toString(2).length - maxNoiseAbs.toString(2).length));

  return { values, rawModT, noiseBudgetBits: ratioBits, maxNoiseAbs };
}

export function minFheDecryptVector(secretKey, ct, count = MIN_FHE_N) {
  return minFheDecryptVectorWithTelemetry(secretKey, ct, { count }).values;
}

export function minFheDecryptScalar(secretKey, ct) {
  const tel = minFheDecryptVectorWithTelemetry(secretKey, ct, { count: 1 });
  return { value: tel.values[0], rawInt: tel.rawModT[0], noiseBudgetBits: tel.noiseBudgetBits };
}

export function minFheAdd(ctA, ctB) {
  if ((ctA.scale || 1) !== (ctB.scale || 1)) {
    throw new RangeError(`Scale mismatch in minFheAdd (${ctA.scale} vs ${ctB.scale})`);
  }
  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: polyAdd2(ctA.a, ctB.a),
    b: polyAdd2(ctA.b, ctB.b),
    scale: ctA.scale || 1,
    mulDepth: Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0)
  });
}

export function minFheSub(ctA, ctB) {
  if ((ctA.scale || 1) !== (ctB.scale || 1)) {
    throw new RangeError(`Scale mismatch in minFheSub (${ctA.scale} vs ${ctB.scale})`);
  }
  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: polySub2(ctA.a, ctB.a),
    b: polySub2(ctA.b, ctB.b),
    scale: ctA.scale || 1,
    mulDepth: Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0)
  });
}

export function minFheNeg(ctA) {
  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: polyNeg2(ctA.a),
    b: polyNeg2(ctA.b),
    scale: ctA.scale || 1,
    mulDepth: ctA.mulDepth || 0
  });
}

export function minFheAddPlain(ctA, plainScalarOrVec) {
  const arr = Array.isArray(plainScalarOrVec) || ArrayBuffer.isView(plainScalarOrVec)
    ? plainScalarOrVec
    : [plainScalarOrVec];
  const mPoly = encodePlainPolyModT(arr, ctA.scale || 1);
  const dm = deltaScalePlainLimbs(mPoly);
  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: [new Uint32Array(ctA.a[0]), new Uint32Array(ctA.a[1])],
    b: polyAdd2(ctA.b, dm),
    scale: ctA.scale || 1,
    mulDepth: ctA.mulDepth || 0
  });
}

export function minFheMulPlainInt(ctA, intFactor) {
  const k = Math.round(Number(intFactor));
  const f0 = ((k % MIN_FHE_Q0) + MIN_FHE_Q0) % MIN_FHE_Q0;
  const f1 = ((k % MIN_FHE_Q1) + MIN_FHE_Q1) % MIN_FHE_Q1;
  const a0 = new Uint32Array(MIN_FHE_N);
  const a1 = new Uint32Array(MIN_FHE_N);
  const b0 = new Uint32Array(MIN_FHE_N);
  const b1 = new Uint32Array(MIN_FHE_N);
  for (let i = 0; i < MIN_FHE_N; i++) {
    a0[i] = minFheMulMod30(ctA.a[0][i], f0, MIN_FHE_Q0);
    a1[i] = minFheMulMod30(ctA.a[1][i], f1, MIN_FHE_Q1);
    b0[i] = minFheMulMod30(ctA.b[0][i], f0, MIN_FHE_Q0);
    b1[i] = minFheMulMod30(ctA.b[1][i], f1, MIN_FHE_Q1);
  }
  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: [a0, a1],
    b: [b0, b1],
    scale: ctA.scale || 1,
    mulDepth: ctA.mulDepth || 0
  });
}

/**
 * Packs the 4 input polynomials `(a1, b1, a2, b2)` across all 5 30-bit RNS primes
 * (`4 * 5 * 256 = 5,120` `u32`s) for exact 150-bit BFV negacyclic convolution on CPU or WebGPU.
 */
export function minFhePackTensorInputs5(ctA, ctB) {
  const polys = [ctA.a, ctA.b, ctB.a, ctB.b];
  const flat = new Uint32Array(4 * 5 * MIN_FHE_N);
  for (let k = 0; k < 4; k++) {
    const limbs2 = polys[k];
    for (let i = 0; i < MIN_FHE_N; i++) {
      const cSigned = crt2SignedBig(limbs2[0][i], limbs2[1][i]);
      for (let l = 0; l < 5; l++) {
        const pBig = BigInt(MIN_FHE_PRIMES[l]);
        let r = cSigned % pBig;
        if (r < 0n) r += pBig;
        flat[(k * 5 + l) * MIN_FHE_N + i] = Number(r) >>> 0;
      }
    }
  }
  return flat;
}

/**
 * Finishes BFV scaling `round((T / Q) * (c0, c1, c2))` and 4-digit base-2^15 relinearization
 * given the 3 inverse-NTT 5-prime tensor outputs `(c0_5, c1_5, c2_5)` (`3 * 5 * 256` `u32`s).
 */
export function minFheFinishTensorAndRelinFrom5(convFlat3x5, relinKey, outScale = 1, outDepth = 1) {
  const c0 = [new Uint32Array(MIN_FHE_N), new Uint32Array(MIN_FHE_N)];
  const c1 = [new Uint32Array(MIN_FHE_N), new Uint32Array(MIN_FHE_N)];
  const c2Digits = Array.from({ length: MIN_FHE_GADGET_DIGITS }, () => [
    new Uint32Array(MIN_FHE_N),
    new Uint32Array(MIN_FHE_N)
  ]);
  const mask15 = BigInt(MIN_FHE_GADGET_BASE - 1);
  const shift15 = BigInt(MIN_FHE_GADGET_BITS);

  for (let i = 0; i < MIN_FHE_N; i++) {
    const raw = [0n, 0n, 0n];
    for (let t = 0; t < 3; t++) {
      const base = t * 5 * MIN_FHE_N;
      const z = crt5SignedBig(
        convFlat3x5[base + 0 * MIN_FHE_N + i],
        convFlat3x5[base + 1 * MIN_FHE_N + i],
        convFlat3x5[base + 2 * MIN_FHE_N + i],
        convFlat3x5[base + 3 * MIN_FHE_N + i],
        convFlat3x5[base + 4 * MIN_FHE_N + i]
      );
      const num = z >= 0n
        ? (T_BIG * z + MIN_FHE_HALF_Q_BIG) / MIN_FHE_Q_BIG
        : -((T_BIG * (-z) + MIN_FHE_HALF_Q_BIG) / MIN_FHE_Q_BIG);
      raw[t] = bigModPos(num, MIN_FHE_Q_BIG);
    }

    c0[0][i] = Number(raw[0] % BigInt(MIN_FHE_Q0)) >>> 0;
    c0[1][i] = Number(raw[0] % BigInt(MIN_FHE_Q1)) >>> 0;
    c1[0][i] = Number(raw[1] % BigInt(MIN_FHE_Q0)) >>> 0;
    c1[1][i] = Number(raw[1] % BigInt(MIN_FHE_Q1)) >>> 0;

    let rem2 = raw[2];
    for (let d = 0; d < MIN_FHE_GADGET_DIGITS; d++) {
      const dig = Number(rem2 & mask15) >>> 0;
      c2Digits[d][0][i] = dig;
      c2Digits[d][1][i] = dig;
      rem2 >>= shift15;
    }
  }

  // Relinearize c2 via 4-digit NTT inner product
  for (let l = 0; l < 2; l++) {
    const p = MIN_FHE_PRIMES[l];
    const accAHat = new Uint32Array(MIN_FHE_N);
    const accBHat = new Uint32Array(MIN_FHE_N);
    for (let d = 0; d < MIN_FHE_GADGET_DIGITS; d++) {
      const digHat = minFheNttForward(c2Digits[d][l], l);
      const kA = relinKey.aHat[d][l];
      const kB = relinKey.bHat[d][l];
      for (let i = 0; i < MIN_FHE_N; i++) {
        let sa = accAHat[i] + minFheMulMod30(digHat[i], kA[i], p);
        accAHat[i] = sa >= p ? sa - p : sa;
        let sb = accBHat[i] + minFheMulMod30(digHat[i], kB[i], p);
        accBHat[i] = sb >= p ? sb - p : sb;
      }
    }
    const relA = minFheNttInverse(accAHat, l);
    const relB = minFheNttInverse(accBHat, l);
    for (let i = 0; i < MIN_FHE_N; i++) {
      const sa = c1[l][i] + relA[i];
      c1[l][i] = sa >= p ? sa - p : sa;
      const sb = c0[l][i] + relB[i];
      c0[l][i] = sb >= p ? sb - p : sb;
    }
  }

  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: c1,
    b: c0,
    scale: outScale,
    mulDepth: outDepth
  });
}

/**
 * Pure-JS Depth-1 Homomorphic Multiplication `ctA * ctB` with base-2^15 gadget relinearization.
 * Note: `(Delta * m1) * (Delta * m2) * (T / Q)` yields `Delta * (m1 * m2 mod T)` at `outScale = scaleA * scaleB`.
 */
export function minFheMul(ctA, ctB, relinKey) {
  if (!relinKey || relinKey.format !== 'numerak-min-fhe-rlk-v1') {
    throw new TypeError('minFheMul requires a valid relinKey');
  }
  const flat4x5 = minFhePackTensorInputs5(ctA, ctB);
  const hats = new Uint32Array(4 * 5 * MIN_FHE_N);
  for (let k = 0; k < 4; k++) {
    for (let l = 0; l < 5; l++) {
      const off = (k * 5 + l) * MIN_FHE_N;
      hats.set(minFheNttForward(flat4x5.subarray(off, off + MIN_FHE_N), l), off);
    }
  }

  // Tensor in NTT space:
  // ct = b + a*s => (b1 + a1*s)(b2 + a2*s) = (b1*b2) + (a1*b2 + b1*a2)*s + (a1*a2)*s^2
  // Recall polys order in flat4x5: [0]=a1, [1]=b1, [2]=a2, [3]=b2
  const conv3x5 = new Uint32Array(3 * 5 * MIN_FHE_N);
  for (let l = 0; l < 5; l++) {
    const p = MIN_FHE_PRIMES[l];
    const a1H = hats.subarray((0 * 5 + l) * MIN_FHE_N, (0 * 5 + l + 1) * MIN_FHE_N);
    const b1H = hats.subarray((1 * 5 + l) * MIN_FHE_N, (1 * 5 + l + 1) * MIN_FHE_N);
    const a2H = hats.subarray((2 * 5 + l) * MIN_FHE_N, (2 * 5 + l + 1) * MIN_FHE_N);
    const b2H = hats.subarray((3 * 5 + l) * MIN_FHE_N, (3 * 5 + l + 1) * MIN_FHE_N);

    const c0H = new Uint32Array(MIN_FHE_N);
    const c1H = new Uint32Array(MIN_FHE_N);
    const c2H = new Uint32Array(MIN_FHE_N);
    for (let i = 0; i < MIN_FHE_N; i++) {
      c0H[i] = minFheMulMod30(b1H[i], b2H[i], p);
      const cross = minFheMulMod30(a1H[i], b2H[i], p) + minFheMulMod30(b1H[i], a2H[i], p);
      c1H[i] = cross >= p ? cross - p : cross;
      c2H[i] = minFheMulMod30(a1H[i], a2H[i], p);
    }

    conv3x5.set(minFheNttInverse(c0H, l), (0 * 5 + l) * MIN_FHE_N);
    conv3x5.set(minFheNttInverse(c1H, l), (1 * 5 + l) * MIN_FHE_N);
    conv3x5.set(minFheNttInverse(c2H, l), (2 * 5 + l) * MIN_FHE_N);
  }

  const outScale = (ctA.scale || 1) * (ctB.scale || 1);
  const outDepth = Math.max(ctA.mulDepth || 0, ctB.mulDepth || 0) + 1;
  return minFheFinishTensorAndRelinFrom5(conv3x5, relinKey, outScale, outDepth);
}

export function minFheSquare(ctA, relinKey) {
  return minFheMul(ctA, ctA, relinKey);
}

/**
 * Evaluates a quadratic polynomial `c2 * x^2 + c1 * x + c0` entirely on encrypted `ctX`.
 */
export function minFheEvalPoly2(ctX, [c0 = 0, c1 = 0, c2 = 0], relinKey) {
  const s = ctX.scale || 1;
  const x2 = minFheSquare(ctX, relinKey); // scale = s^2
  let acc = minFheMulPlainInt(x2, Math.round(c2));
  if (c1 !== 0) {
    // Align linear term scale `s` -> `s^2` by integer factor `s`
    const linAligned = Object.freeze({
      ...minFheMulPlainInt(ctX, Math.round(c1 * s)),
      scale: s * s
    });
    acc = minFheAdd(acc, linAligned);
  }
  if (c0 !== 0) {
    acc = minFheAddPlain(acc, c0);
  }
  return acc;
}

// ============================================================================
// ENCRYPTED BIDIRECTIONAL CHAT & COMPACT WIRE SERIALIZATION
// ============================================================================

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const pad = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = pad + '='.repeat((4 - (pad.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Encrypts a UTF-8 chat message (up to 255 bytes per RLWE block; slot 0 stores byte length)
 * so untrusted servers/relays can perform homomorphic transforms on the encrypted chat stream.
 */
export function minFheEncryptText(key, text) {
  const utf8 = new TextEncoder().encode(String(text ?? '')).subarray(0, MIN_FHE_N - 1);
  const slots = new Int32Array(MIN_FHE_N);
  slots[0] = utf8.length;
  for (let i = 0; i < utf8.length; i++) slots[i + 1] = utf8[i];
  return minFheEncryptVector(key, slots, { scale: 1 });
}

export function minFheDecryptText(secretKey, ct) {
  const tel = minFheDecryptVectorWithTelemetry(secretKey, ct, { count: MIN_FHE_N });
  const len = Math.max(0, Math.min(MIN_FHE_N - 1, tel.rawModT[0]));
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = ((tel.rawModT[i + 1] % 256) + 256) % 256;
  }
  return {
    text: new TextDecoder().decode(bytes),
    byteLength: len,
    noiseBudgetBits: tel.noiseBudgetBits
  };
}

/**
 * Applies a homomorphic character offset (e.g. blind relay watermark / Caesar shift on slots `1..maxLen`)
 * directly on an encrypted chat ciphertext WITHOUT any secret key!
 */
export function minFheHomomorphicShiftText(ct, byteDelta = 0, maxSlots = MIN_FHE_N - 1) {
  if (!byteDelta) return ct;
  const deltaVec = new Int32Array(MIN_FHE_N);
  for (let i = 1; i <= Math.min(MIN_FHE_N - 1, maxSlots); i++) deltaVec[i] = byteDelta;
  return minFheAddPlain(ct, deltaVec);
}

/**
 * Serializes a 2-limb `N = 256` ciphertext into a compact `4,108`-byte binary / Base64URL wire packet.
 */
export function minFheSerializeCiphertext(ct) {
  const buf = new ArrayBuffer(12 + 4 * MIN_FHE_N * 4);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x4d464845, true); // 'MFHE'
  dv.setFloat32(4, ct.scale || 1, true);
  dv.setUint32(8, ct.mulDepth || 0, true);
  const words = new Uint32Array(buf, 12);
  words.set(ct.a[0], 0);
  words.set(ct.a[1], MIN_FHE_N);
  words.set(ct.b[0], 2 * MIN_FHE_N);
  words.set(ct.b[1], 3 * MIN_FHE_N);
  return bytesToBase64Url(new Uint8Array(buf));
}

export function minFheDeserializeCiphertext(b64) {
  const bytes = base64UrlToBytes(b64);
  if (bytes.byteLength < 12 + 4 * MIN_FHE_N * 4) {
    throw new RangeError('Invalid minFhe ciphertext packet length');
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x4d464845) {
    throw new Error('Invalid minFhe ciphertext magic header');
  }
  const scale = Math.round(dv.getFloat32(4, true) * 1000) / 1000 || 1;
  const mulDepth = dv.getUint32(8, true);
  const words = new Uint32Array(MIN_FHE_N * 4);
  for (let i = 0; i < words.length; i++) words[i] = dv.getUint32(12 + i * 4, true);
  return Object.freeze({
    format: 'numerak-min-fhe-ct-v1',
    a: [words.slice(0, MIN_FHE_N), words.slice(MIN_FHE_N, 2 * MIN_FHE_N)],
    b: [words.slice(2 * MIN_FHE_N, 3 * MIN_FHE_N), words.slice(3 * MIN_FHE_N, 4 * MIN_FHE_N)],
    scale,
    mulDepth
  });
}

/**
 * Serializes a 2-limb `N = 256` RLWE `publicKey` (`4,100` bytes binary -> Base64URL)
 * for asymmetric encryption without exposing `secretKey`.
 */
export function minFheSerializePublicKey(publicKey) {
  if (!publicKey || publicKey.format !== 'numerak-min-fhe-pk-v1') {
    throw new TypeError('minFheSerializePublicKey expects a valid publicKey');
  }
  const buf = new ArrayBuffer(4 + 4 * MIN_FHE_N * 4);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x4d46504b, true); // 'MFPK'
  const words = new Uint32Array(buf, 4);
  words.set(publicKey.a[0], 0);
  words.set(publicKey.a[1], MIN_FHE_N);
  words.set(publicKey.b[0], 2 * MIN_FHE_N);
  words.set(publicKey.b[1], 3 * MIN_FHE_N);
  return bytesToBase64Url(new Uint8Array(buf));
}

export function minFheDeserializePublicKey(b64) {
  const bytes = base64UrlToBytes(b64);
  if (bytes.byteLength < 4 + 4 * MIN_FHE_N * 4) {
    throw new RangeError('Invalid minFhe publicKey packet length');
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x4d46504b) {
    throw new Error('Invalid minFhe publicKey magic header');
  }
  const words = new Uint32Array(MIN_FHE_N * 4);
  for (let i = 0; i < words.length; i++) words[i] = dv.getUint32(4 + i * 4, true);
  const a = [words.slice(0, MIN_FHE_N), words.slice(MIN_FHE_N, 2 * MIN_FHE_N)];
  const b = [words.slice(2 * MIN_FHE_N, 3 * MIN_FHE_N), words.slice(3 * MIN_FHE_N, 4 * MIN_FHE_N)];
  return Object.freeze({
    format: 'numerak-min-fhe-pk-v1',
    a,
    b,
    aHat: [minFheNttForward(a[0], 0), minFheNttForward(a[1], 1)],
    bHat: [minFheNttForward(b[0], 0), minFheNttForward(b[1], 1)]
  });
}

/**
 * Serializes a 6-digit gadget `relinKey` (`24,588` bytes binary -> Base64URL)
 * so a blind compute host can evaluate homomorphic products with `secretKey = null`.
 */
export function minFheSerializeRelinKey(relinKey) {
  if (!relinKey || relinKey.format !== 'numerak-min-fhe-rlk-v1') {
    throw new TypeError('minFheSerializeRelinKey expects a valid relinKey');
  }
  const totalWords = MIN_FHE_GADGET_DIGITS * 4 * MIN_FHE_N;
  const buf = new ArrayBuffer(12 + totalWords * 4);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x4d46524b, true); // 'MFRK'
  dv.setUint32(4, MIN_FHE_GADGET_DIGITS, true);
  dv.setUint32(8, MIN_FHE_N, true);
  const words = new Uint32Array(buf, 12);
  let off = 0;
  for (let d = 0; d < MIN_FHE_GADGET_DIGITS; d++) {
    words.set(relinKey.aHat[d][0], off); off += MIN_FHE_N;
    words.set(relinKey.aHat[d][1], off); off += MIN_FHE_N;
    words.set(relinKey.bHat[d][0], off); off += MIN_FHE_N;
    words.set(relinKey.bHat[d][1], off); off += MIN_FHE_N;
  }
  return bytesToBase64Url(new Uint8Array(buf));
}

export function minFheDeserializeRelinKey(b64) {
  const bytes = base64UrlToBytes(b64);
  const totalWords = MIN_FHE_GADGET_DIGITS * 4 * MIN_FHE_N;
  if (bytes.byteLength < 12 + totalWords * 4) {
    throw new RangeError('Invalid minFhe relinKey packet length');
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x4d46524b) {
    throw new Error('Invalid minFhe relinKey magic header');
  }
  const digits = dv.getUint32(4, true);
  const n = dv.getUint32(8, true);
  if (digits !== MIN_FHE_GADGET_DIGITS || n !== MIN_FHE_N) {
    throw new Error(`Unsupported minFhe relinKey dimensions (digits=${digits}, N=${n})`);
  }
  const words = new Uint32Array(totalWords);
  for (let i = 0; i < totalWords; i++) words[i] = dv.getUint32(12 + i * 4, true);
  const aHat = [];
  const bHat = [];
  let off = 0;
  for (let d = 0; d < MIN_FHE_GADGET_DIGITS; d++) {
    const a0 = words.slice(off, off + MIN_FHE_N); off += MIN_FHE_N;
    const a1 = words.slice(off, off + MIN_FHE_N); off += MIN_FHE_N;
    const b0 = words.slice(off, off + MIN_FHE_N); off += MIN_FHE_N;
    const b1 = words.slice(off, off + MIN_FHE_N); off += MIN_FHE_N;
    aHat.push([a0, a1]);
    bHat.push([b0, b1]);
  }
  return Object.freeze({
    format: 'numerak-min-fhe-rlk-v1',
    aHat,
    bHat
  });
}

/**
 * Computes an 8-byte (16-hex) sponge fingerprint of `publicKey` so clients and blind hosts
 * can verify key isolation without ever exporting `secretKey`.
 */
export function minFhePublicKeyFingerprint(publicKey) {
  const pkWire = typeof publicKey === 'string' ? publicKey : minFheSerializePublicKey(publicKey);
  const digest8 = goldenSpongeHash(['numerak-min-fhe-pk-fp-v1', pkWire], 8);
  let hex = '';
  for (let i = 0; i < digest8.length; i++) hex += digest8[i].toString(16).padStart(2, '0');
  return hex;
}

/**
 * Creates a 28-byte Lucas-Prime `F_{L_313}` authenticated receipt binding an FHE operation,
 * input ciphertexts, and output ciphertext.
 */
export function minFheCreateReceipt(receiptKey32, opName, inputCts, outputCt) {
  const nonce12 = goldenRandomBytes(12);
  const inSerial = inputCts.map((c) => (typeof c === 'string' ? c : minFheSerializeCiphertext(c))).join('|');
  const outSerial = typeof outputCt === 'string' ? outputCt : minFheSerializeCiphertext(outputCt);
  const digest = goldenSpongeHash([opName, inSerial, outSerial], 32);
  const otk64 = goldenSpongeKDF(receiptKey32, nonce12, 'numerak-min-fhe-lucas-l313-otk', 64);
  const tag28 = computeGoldenLucasMac(otk64, new TextEncoder().encode(opName), digest);
  return Object.freeze({
    opName,
    nonceB64: bytesToBase64Url(nonce12),
    digestB64: bytesToBase64Url(digest),
    lucasTag28B64: bytesToBase64Url(tag28)
  });
}

export function minFheVerifyReceipt(receiptKey32, receipt, inputCts, outputCt) {
  if (!receipt || !receipt.nonceB64 || !receipt.lucasTag28B64) return false;
  const nonce12 = base64UrlToBytes(receipt.nonceB64);
  const actualTag = base64UrlToBytes(receipt.lucasTag28B64);
  const inSerial = inputCts.map((c) => (typeof c === 'string' ? c : minFheSerializeCiphertext(c))).join('|');
  const outSerial = typeof outputCt === 'string' ? outputCt : minFheSerializeCiphertext(outputCt);
  const digest = goldenSpongeHash([receipt.opName, inSerial, outSerial], 32);
  const otk64 = goldenSpongeKDF(receiptKey32, nonce12, 'numerak-min-fhe-lucas-l313-otk', 64);
  const expectedTag = computeGoldenLucasMac(otk64, new TextEncoder().encode(receipt.opName), digest);
  return ctEqualBytes(expectedTag, actualTag);
}
