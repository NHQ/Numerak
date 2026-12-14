/**
 * GoldenCoreRns7.js — Carry-Free 7-Prime 30-Bit Golden-Split RNS, Shoup30 Modular ALU & Garner CRT
 * for Numerak Core Mathematics (`core-math`).
 *
 * Ported from Pure-Golden Cryptography (`GoldenHE128`) and Compositional Tiled SMT:
 *  - 7 distinct 30-bit Golden-split Proth-style primes `p_l === 1 or 4 (mod 5)` (`8192 | (p_l - 1)`),
 *    providing a `~209.8`-bit carry-free dynamic range `M_7 = prod_{l=0}^6 p_l` (`> 2^209`).
 *  - Precomputed Shoup-style 30-bit reciprocals (`mulModShoup30`) and pure-integer ring operations
 *    (`rns7EncodeBigInt`, `rns7Add`, `rns7Sub`, `rns7Mul`, `rns7EvalPoly`, `rns7DotProduct`) with
 *    zero multi-word carry propagation during intermediate arithmetic.
 *  - Scalar-GPR Mixed-Radix Garner CRT (`rns7DecodeBigInt`, `rns7DecodeToMwnLimbs`) reconstructing
 *    unsigned `[0, M_7)` or signed `[-M_7/2, M_7/2)` integers directly into `BigInt` or `Uint32Array`
 *    MWN limb slices (`limbCount` x `u32`).
 */

export const CORE_RNS7_PRIMES = Object.freeze([
  1073479681, // 0x3ffc0001 (=== 1 mod 5, 8192 | q-1)
  1073643521, // 0x3ffe8001 (=== 1 mod 5, 8192 | q-1)
  1073430529, // 0x3ffb4001 (=== 4 mod 5, 8192 | q-1)
  1073233921, // 0x3ff84001 (=== 1 mod 5, 8192 | q-1)
  1073184769, // 0x3ff78001 (=== 4 mod 5, 8192 | q-1)
  1073029121, // 0x3ff52001 (=== 1 mod 5, 8192 | q-1)
  1072857089  // 0x3ff28001 (=== 4 mod 5, 8192 | q-1)
]);

export const CORE_RNS7_MODULUS_BIG = CORE_RNS7_PRIMES.reduce((acc, p) => acc * BigInt(p), 1n);
export const CORE_RNS7_HALF_MODULUS_BIG = CORE_RNS7_MODULUS_BIG >> 1n;

function modPow30(base, exp, mod) {
  let res = 1n;
  let b = BigInt(base) % BigInt(mod);
  let e = BigInt(exp);
  const m = BigInt(mod);
  while (e > 0n) {
    if (e & 1n) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return Number(res) >>> 0;
}

export function mulModP30(a, b, p) {
  return Number((BigInt(a >>> 0) * BigInt(b >>> 0)) % BigInt(p >>> 0)) >>> 0;
}

/**
 * Precomputes `bShoup = floor((b * 2^30) / p)` for fast Shoup30 modular multiplication.
 */
export function precomputeShoup30(b, p) {
  const bClean = ((b % p) + p) % p;
  const shoup = Number((BigInt(bClean) << 30n) / BigInt(p)) >>> 0;
  return { factor: bClean >>> 0, shoup };
}

/**
 * Pure 30-bit Shoup modular multiplication `(a * b) mod p` for `0 <= a < p < 2^30`.
 */
export function mulModShoup30(a, b, bShoup, p) {
  const q = Number((BigInt(a >>> 0) * BigInt(bShoup >>> 0)) >> 30n);
  let r = Number(BigInt(a >>> 0) * BigInt(b >>> 0) - BigInt(q) * BigInt(p >>> 0));
  if (r >= p) r -= p;
  if (r >= p) r -= p;
  if (r < 0) r += p;
  return r >>> 0;
}

// Precomputed Garner mixed-radix inverse table: GARNER_INV[i][j] = (p_i)^-1 mod p_j for i < j
const GARNER_INV = (() => {
  const L = CORE_RNS7_PRIMES.length;
  const tbl = Array.from({ length: L }, () => new Uint32Array(L));
  for (let i = 0; i < L; i++) {
    const pi = CORE_RNS7_PRIMES[i];
    for (let j = i + 1; j < L; j++) {
      const pj = CORE_RNS7_PRIMES[j];
      tbl[i][j] = modPow30(pi % pj, pj - 2, pj);
    }
  }
  return tbl;
})();

const GARNER_PREFIX_PROD_BIG = (() => {
  const prods = [1n];
  for (let i = 0; i < CORE_RNS7_PRIMES.length - 1; i++) {
    prods.push(prods[i] * BigInt(CORE_RNS7_PRIMES[i]));
  }
  return prods;
})();

/**
 * Encodes an arbitrary `BigInt` (unsigned or signed) into a 7-lane `Uint32Array` RNS residue vector.
 */
export function rns7EncodeBigInt(value, out = new Uint32Array(7)) {
  const v = BigInt(value);
  for (let l = 0; l < 7; l++) {
    const p = BigInt(CORE_RNS7_PRIMES[l]);
    let rem = v % p;
    if (rem < 0n) rem += p;
    out[l] = Number(rem) >>> 0;
  }
  return out;
}

/**
 * Encodes an unsigned MWN `Uint32Array` limb slice (`limbCount` x `u32` LE) into 7 RNS residues.
 */
export function rns7EncodeMwnLimbs(limbs, offset = 0, limbCount = limbs.length) {
  const out = new Uint32Array(7);
  for (let l = 0; l < 7; l++) {
    const p = BigInt(CORE_RNS7_PRIMES[l]);
    let acc = 0n;
    for (let w = limbCount - 1; w >= 0; w--) {
      acc = ((acc << 32n) | BigInt(limbs[offset + w] >>> 0)) % p;
    }
    out[l] = Number(acc) >>> 0;
  }
  return out;
}

export function rns7Add(a, b, out = new Uint32Array(7)) {
  for (let l = 0; l < 7; l++) {
    const p = CORE_RNS7_PRIMES[l];
    const s = (a[l] >>> 0) + (b[l] >>> 0);
    out[l] = (s >= p ? s - p : s) >>> 0;
  }
  return out;
}

export function rns7Sub(a, b, out = new Uint32Array(7)) {
  for (let l = 0; l < 7; l++) {
    const p = CORE_RNS7_PRIMES[l];
    const d = (a[l] | 0) - (b[l] | 0);
    out[l] = (d < 0 ? d + p : d) >>> 0;
  }
  return out;
}

export function rns7Mul(a, b, out = new Uint32Array(7)) {
  for (let l = 0; l < 7; l++) {
    out[l] = mulModP30(a[l], b[l], CORE_RNS7_PRIMES[l]);
  }
  return out;
}

/**
 * Evaluates a polynomial `c_0 + c_1 x + ... + c_d x^d` over 210-bit integers completely carry-free.
 */
export function rns7EvalPoly(xResidues, coeffsBigOrNum) {
  const deg = coeffsBigOrNum.length - 1;
  if (deg < 0) return new Uint32Array(7);
  const acc = rns7EncodeBigInt(BigInt(coeffsBigOrNum[deg]));
  for (let k = deg - 1; k >= 0; k--) {
    rns7Mul(acc, xResidues, acc);
    const ck = rns7EncodeBigInt(BigInt(coeffsBigOrNum[k]));
    rns7Add(acc, ck, acc);
  }
  return acc;
}

/**
 * Evaluates a carry-free inner product `\sum_i a_i * b_i` over 210-bit integers.
 */
export function rns7DotProduct(vecABig, vecBBig) {
  if (vecABig.length !== vecBBig.length) {
    throw new RangeError('rns7DotProduct requires equal-length vectors');
  }
  const acc = new Uint32Array(7);
  const tmpA = new Uint32Array(7);
  const tmpB = new Uint32Array(7);
  const prod = new Uint32Array(7);
  for (let i = 0; i < vecABig.length; i++) {
    rns7EncodeBigInt(vecABig[i], tmpA);
    rns7EncodeBigInt(vecBBig[i], tmpB);
    rns7Mul(tmpA, tmpB, prod);
    rns7Add(acc, prod, acc);
  }
  return acc;
}

/**
 * Scalar-GPR Mixed-Radix Garner CRT reconstruction (`7` scalar mixed-radix digits -> exact `BigInt`).
 */
export function rns7DecodeBigInt(residues, { signed = false } = {}) {
  const digits = new Uint32Array(7);
  for (let i = 0; i < 7; i++) digits[i] = residues[i] >>> 0;

  for (let i = 0; i < 7; i++) {
    const di = digits[i];
    for (let j = i + 1; j < 7; j++) {
      const pj = CORE_RNS7_PRIMES[j];
      let diff = (digits[j] | 0) - ((di % pj) | 0);
      if (diff < 0) diff += pj;
      digits[j] = mulModP30(diff >>> 0, GARNER_INV[i][j], pj);
    }
  }

  let val = 0n;
  for (let i = 0; i < 7; i++) {
    val += BigInt(digits[i]) * GARNER_PREFIX_PROD_BIG[i];
  }
  if (signed && val > CORE_RNS7_HALF_MODULUS_BIG) {
    val -= CORE_RNS7_MODULUS_BIG;
  }
  return val;
}

/**
 * Reconstructs a 7-prime RNS residue vector directly into a contiguous `Uint32Array(limbCount)` MWN slice.
 */
export function rns7DecodeToMwnLimbs(residues, limbCount = 8, out = new Uint32Array(limbCount), offset = 0) {
  let val = rns7DecodeBigInt(residues, { signed: false });
  for (let w = 0; w < limbCount; w++) {
    out[offset + w] = Number(val & 0xffffffffn) >>> 0;
    val >>= 32n;
  }
  return out;
}
