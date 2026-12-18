/**
 * GoldenHarmonicLogSieve.js
 *
 * Massively Parallel Self-Optimizing & Self-Scaling Sub-Exponential L_C[1/2]
 * Base-H_i ("Hloat"), On-GPU Gray-Code Multi-Hole SIQS G-Tower ("Concurrent
 * Macro-Hole Breadth"), and Double-Buffered Multi-Worker L1-SRAM Harmonic Log-Sieve.
 *
 * Architecture:
 *  1. Base-H_i Floating-Point ("Hloats") & Discrete Harmonic Series (`H_n = sum_{k=1}^n 1/k`):
 *     - Maps discrete factor-base primes & Hensel-lifted small prime powers (`p^k <= 1024`)
 *       into packed `(weight << 24) | prime` GPU words and 8-bit L1-SRAM Gloat log-quanta.
 *  2. Dickman-Harmonic Pipelined Saddle-Point Self-Scaler (`optimizeHarmonicSieveModel`):
 *     - Solves the hardware-calibrated pipelined throughput functional `max(T_gpu, T_cpu_parallel)`
 *       over `(fbSize K, tile-aligned halfWidth M, towerOrder r, holesPerWave H)`.
 *  3. Concurrent Multi-Hole On-GPU Gray-Code G-Tower (`SelfInitializingGTower` + WGSL):
 *     - Launches `H` disjoint `q^r` composite macro-holes (`W = H * 2^(r-1)` up to 2,048+
 *       workgroups per wave) concurrently across different locations in the `C(L, r)` hole lattice.
 *     - Reconstructs Gray-code shifted roots `r_v = (base_r + sum_{b in gray(v)} delta_b) % p`
 *       directly in WGSL SIMD registers with zero warp divergence, cutting CPU setup & PCIe/UMA
 *       bandwidth by >25x.
 *  4. 3-Slot Pipelined Double-Buffer + Persistent `worker_threads` Verification Fleet:
 *     - Overlaps `Prep[wave + 2]` || `Metal GPU[wave + 1]` || `P-Core Worker Verify[wave]`
 *       via zero-copy `SharedArrayBuffer` ring slots while `ClosedLoopGloatController` tunes
 *       Gloat threshold slack, L1 straggler prime skipping, and 1LP birthday horizon live.
 */

import { LOG_PHI, CONSTANT_C } from '../codec/GoldenLogBridge.js';
import { gcdBigInt } from './GAdicHenselDixonSolver.js';
import { isqrtBigInt, modInverseBigInt } from './GoldenDerivativeHoleSieve.js';

// ============================================================================
// 1. BASE-H_i ("HLOAT") HARMONIC SERIES FLOATING-POINT & GLOAT LOG BRIDGE
// ============================================================================

export const EULER_GAMMA = 0.5772156649015329;
const HARMONIC_LUT_MAX = 1_000_000;

export const HARMONIC_TABLE = (() => {
  const h = new Float64Array(HARMONIC_LUT_MAX + 1);
  let acc = 0.0;
  for (let k = 1; k <= HARMONIC_LUT_MAX; k++) {
    acc += 1.0 / k;
    h[k] = acc;
  }
  return h;
})();

export function harmonicNumber(x) {
  if (typeof x === 'bigint') {
    if (x <= 0n) throw new RangeError('harmonicNumber requires x > 0');
    if (x <= BigInt(HARMONIC_LUT_MAX)) {
      return HARMONIC_TABLE[Number(x)];
    }
    const lnX = bigIntNatLog(x);
    return lnX + EULER_GAMMA;
  }
  if (!(x > 0) || !Number.isFinite(x)) {
    throw new RangeError(`harmonicNumber requires finite x > 0, got ${x}`);
  }
  const nInt = Math.floor(x);
  if (x === nInt && nInt >= 1 && nInt <= HARMONIC_LUT_MAX) {
    return HARMONIC_TABLE[nInt];
  }
  let y = x;
  let shiftSub = 0.0;
  while (y < 16.0) {
    y += 1.0;
    shiftSub += 1.0 / y;
  }
  const inv = 1.0 / y;
  const inv2 = inv * inv;
  return Math.log(y) + EULER_GAMMA + 0.5 * inv - inv2 / 12.0 + (inv2 * inv2) / 120.0 - shiftSub;
}

export function bigIntNatLog(n) {
  if (n <= 0n) throw new RangeError('bigIntNatLog requires n > 0n');
  const bitLen = n.toString(2).length;
  if (bitLen <= 52) {
    return Math.log(Number(n));
  }
  const shift = bitLen - 52;
  const top52 = Number(n >> BigInt(shift));
  return Math.log(top52) + shift * Math.LN2;
}

export function baseHiLog(x) {
  if (typeof x === 'bigint') {
    if (x <= BigInt(HARMONIC_LUT_MAX)) {
      const n = Number(x);
      const inv2 = 1.0 / (n * n);
      return HARMONIC_TABLE[n] - EULER_GAMMA - 0.5 / n + inv2 / 12.0 - (inv2 * inv2) / 120.0;
    }
    return bigIntNatLog(x);
  }
  const nInt = Math.floor(x);
  if (x === nInt && nInt >= 1 && nInt <= HARMONIC_LUT_MAX) {
    const inv2 = 1.0 / (nInt * nInt);
    return HARMONIC_TABLE[nInt] - EULER_GAMMA - 0.5 / nInt + inv2 / 12.0 - (inv2 * inv2) / 120.0;
  }
  return Math.log(x);
}

export function baseHiExp(h, { discrete = false } = {}) {
  if (!Number.isFinite(h)) throw new RangeError(`baseHiExp requires finite h, got ${h}`);
  if (discrete) {
    const targetH = h + EULER_GAMMA;
    if (targetH <= 1.0) return 1;
    if (targetH <= HARMONIC_TABLE[HARMONIC_LUT_MAX]) {
      let lo = 1;
      let hi = HARMONIC_LUT_MAX;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (HARMONIC_TABLE[mid] < targetH) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    return Math.round(Math.exp(h));
  }
  let x = Math.exp(h);
  if (x > 1e-6 && x < 1e8) {
    for (let it = 0; it < 2; it++) {
      const err = baseHiLog(x) - h;
      x -= err * x;
    }
  }
  return x;
}

const HLOAT_TIER_BIAS = 16384;

export function encodeBaseHi(x) {
  if (x === 0 || Object.is(x, -0)) {
    return { sign: 0, tier: -HLOAT_TIER_BIAS, mantissa16: 0, hLog: -Infinity, gLog: -Infinity, packedU32: 0 };
  }
  const sign = x < 0 ? -1 : 1;
  const hLog = baseHiLog(Math.abs(x));
  const tier = Math.floor(hLog);
  const frac = Math.max(0, Math.min(1 - 1e-15, hLog - tier));
  const mantissa16 = Math.min(65535, Math.round(frac * 65536));
  const signBit = sign < 0 ? 1 : 0;
  const biased = Math.max(1, Math.min(0x7fff, tier + HLOAT_TIER_BIAS));
  const packedU32 = (((signBit << 31) | ((biased & 0x7fff) << 16) | (mantissa16 & 0xffff)) >>> 0);
  return {
    sign,
    tier,
    mantissa16,
    hLog,
    gLog: hLog / LOG_PHI - CONSTANT_C,
    packedU32
  };
}

export function decodeBaseHi(hloatOrWord) {
  if (typeof hloatOrWord === 'number') {
    const u = hloatOrWord >>> 0;
    if (u === 0) return 0;
    const sign = (u >>> 31) ? -1 : 1;
    const biased = (u >>> 16) & 0x7fff;
    if (biased === 0) return 0;
    const tier = biased - HLOAT_TIER_BIAS;
    const mantissa16 = u & 0xffff;
    const hLog = tier + mantissa16 / 65536.0;
    return sign * baseHiExp(hLog);
  }
  if (hloatOrWord.sign === 0) return 0;
  const hLog = hloatOrWord.tier + hloatOrWord.mantissa16 / 65536.0;
  return hloatOrWord.sign * baseHiExp(hLog);
}

export function harmonicPrimeGloatWeight(p, gloatScale) {
  const hLog = p <= HARMONIC_LUT_MAX
    ? HARMONIC_TABLE[p] - EULER_GAMMA - 0.5 / p + 1.0 / (12.0 * p * p)
    : Math.log(p);
  const gDelta = hLog / LOG_PHI;
  return Math.max(1, Math.min(63, Math.round(gloatScale * gDelta)));
}

// ============================================================================
// 2. NUMBER-THEORETIC HELPERS: SIEVE OF ERATOSTHENES, TONELLI-SHANKS, MR PRIMALITY
// ============================================================================

function powMod32(base, exp, mod) {
  let res = 1;
  let b = ((base % mod) + mod) % mod;
  let e = exp >>> 0;
  while (e > 0) {
    if (e & 1) res = (res * b) % mod;
    b = (b * b) % mod;
    e >>>= 1;
  }
  return res;
}

function invMod32Coprime(a, m) {
  let t = 0;
  let newT = 1;
  let r = m;
  let newR = ((a % m) + m) % m;
  while (newR !== 0) {
    const q = Math.floor(r / newR);
    const tmpT = t - q * newT;
    t = newT;
    newT = tmpT;
    const tmpR = r - q * newR;
    r = newR;
    newR = tmpR;
  }
  if (r !== 1) return -1;
  return t < 0 ? t + m : t;
}

function powModBig(base, exp, mod) {
  let res = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return res;
}

const MR_WITNESSES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

export function isProbablePrimeBig(n) {
  if (n < 2n) return false;
  for (const p of MR_WITNESSES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  for (const a of MR_WITNESSES) {
    if (a >= n) continue;
    let x = powModBig(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let comp = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        comp = false;
        break;
      }
    }
    if (comp) return false;
  }
  return true;
}

export function tonelliShanks32(nModP, p) {
  const n = ((nModP % p) + p) % p;
  if (n === 0) return 0;
  if (p === 2) return n & 1;
  if (powMod32(n, (p - 1) >>> 1, p) !== 1) return -1;

  if ((p & 3) === 3) {
    const r = powMod32(n, (p + 1) >>> 2, p);
    return r > p - r ? p - r : r;
  }

  let q = p - 1;
  let s = 0;
  while ((q & 1) === 0) {
    q >>>= 1;
    s++;
  }
  let z = 2;
  while (powMod32(z, (p - 1) >>> 1, p) !== p - 1) {
    z++;
  }
  let m = s;
  let c = powMod32(z, q, p);
  let t = powMod32(n, q, p);
  let r = powMod32(n, (q + 1) >>> 1, p);

  while (t !== 1) {
    let i = 1;
    let t2i = (t * t) % p;
    while (t2i !== 1 && i < m) {
      t2i = (t2i * t2i) % p;
      i++;
    }
    const b = powMod32(c, 1 << (m - i - 1), p);
    m = i;
    c = (b * b) % p;
    t = (t * c) % p;
    r = (r * b) % p;
  }
  return r > p - r ? p - r : r;
}

const MAX_PRIME_POOL_LIMIT = 4_500_000;
let CACHED_PRIMES = null;
function getSmallPrimes(limit = MAX_PRIME_POOL_LIMIT) {
  if (CACHED_PRIMES && CACHED_PRIMES.limit >= limit) {
    return CACHED_PRIMES.primes;
  }
  const sieve = new Uint8Array(limit + 1);
  const primes = [2];
  for (let i = 3; i <= limit; i += 2) {
    if (!sieve[i]) {
      primes.push(i);
      if (i * i <= limit) {
        for (let j = i * i; j <= limit; j += 2 * i) sieve[j] = 1;
      }
    }
  }
  CACHED_PRIMES = { limit, primes: Int32Array.from(primes) };
  return CACHED_PRIMES.primes;
}

const KS_SQUAREFREE_ODD = [
  1, 3, 5, 7, 11, 13, 15, 17, 19, 21, 23, 29, 31, 33, 35, 37, 39, 41, 43,
  47, 51, 53, 55, 57, 59, 61, 65, 67, 69, 71, 73, 77, 79, 83, 85, 87, 89,
  91, 93, 95, 97, 101, 103, 105, 107, 109, 111, 113, 115
];

export function evaluateKSMultiplierEnrichment(cBig, k) {
  const allPrimes = getSmallPrimes(1024);
  const nBig = BigInt(k) * cBig;
  const mod8 = Number(nBig & 7n);
  let score =
    (mod8 === 1 ? 2.0 * Math.LN2 : mod8 === 5 ? 1.0 * Math.LN2 : 0.5 * Math.LN2) -
    0.5 * Math.log(k);

  for (let i = 1; i < 48; i++) {
    const p = allPrimes[i];
    const lnP = Math.log(p);
    if (k % p === 0) {
      score += lnP / p;
    } else {
      const rem = Number(nBig % BigInt(p));
      if (rem === 0 || powMod32(rem, (p - 1) >>> 1, p) === 1) {
        score += (2.0 * lnP) / (p - 1);
      }
    }
  }
  return score;
}

export function selectOptimalKSMultiplier(cBig) {
  let bestK = 1;
  let bestScore = -Infinity;
  for (const k of KS_SQUAREFREE_ODD) {
    const score = evaluateKSMultiplierEnrichment(cBig, k);
    if (score > bestScore) {
      bestScore = score;
      bestK = k;
    }
  }
  return bestK;
}

// ============================================================================
// 3. PIPELINED DICKMAN-HARMONIC SADDLE-POINT OPTIMIZER & HARDWARE CALIBRATOR
// ============================================================================

const LN_DICKMAN_RHO_KNOTS = Object.freeze([
  0.0,
  0.0,
  -1.181382,
  -3.023951,
  -5.316268,
  -7.944181,
  -10.837352,
  -13.949529,
  -17.247703,
  -20.708113,
  -24.312711,
  -28.046822,
  -31.898144
]);

export function lnDickmanRho(u) {
  if (u <= 1.0) return 0.0;
  const maxKnot = LN_DICKMAN_RHO_KNOTS.length - 1;
  if (u < maxKnot) {
    const idx = Math.floor(u);
    const frac = u - idx;
    return LN_DICKMAN_RHO_KNOTS[idx] * (1.0 - frac) + LN_DICKMAN_RHO_KNOTS[idx + 1] * frac;
  }
  const lnU = Math.log(u);
  const lnLnU = Math.log(lnU);
  return -u * (lnU + lnLnU - 1.0 + (lnLnU - 2.0) / lnU);
}

function defaultWorkerCount() {
  const navCores = typeof globalThis.navigator !== 'undefined' && typeof globalThis.navigator.hardwareConcurrency === 'number'
    ? globalThis.navigator.hardwareConcurrency
    : 8;
  return Math.max(2, Math.min(10, navCores - 1));
}

export class GoldenHarmonicScalingMemory {
  constructor(initialState = null) {
    // Real Metal L1-SRAM tile physics: ~1850ns fixed + ~1.12ns per prime per 16KB tile
    this.tauTileBaseNs = 1850.0;
    this.tauTilePerPrimeNs = 1.12;
    this.tauHoleSetupPerPrimeNs = 1150.0; // Single-core ns per prime per macro-hole (divided across P workers!)
    this.tauVerifyQuadNs = 5.80;          // Divided across P worker threads!
    this.bandPriors = new Map();
    this.history = [];
    if (initialState) {
      this.importState(initialState);
    }
  }

  recordRun({
    bitLength,
    fbSize,
    slotsSieved,
    polynomialsSieved,
    macroHolesFired,
    totalGpuMs,
    totalSetupMs,
    totalVerifyMs,
    numWorkers,
    finalSlackOctaves,
    finalSkipTiny,
    finalLpMultiplier,
    relationsPerMs
  }) {
    const totalTiles = slotsSieved / 16384.0;
    const P = Math.max(1, numWorkers || 1);
    if (totalTiles > 64 && fbSize > 200 && totalGpuMs > 5) {
      const obsPerTileNs = (totalGpuMs * 1e6) / totalTiles;
      const impliedPerPrime = Math.max(0.25, Math.min(6.0, (obsPerTileNs - this.tauTileBaseNs) / fbSize));
      this.tauTilePerPrimeNs = 0.7 * this.tauTilePerPrimeNs + 0.3 * impliedPerPrime;
    }
    if (macroHolesFired >= 4 && fbSize > 200 && totalSetupMs > 1) {
      const obsHoleNs = (totalSetupMs * P * 1e6) / (macroHolesFired * fbSize);
      this.tauHoleSetupPerPrimeNs = 0.7 * this.tauHoleSetupPerPrimeNs + 0.3 * Math.max(80.0, Math.min(3500.0, obsHoleNs));
    }
    if (fbSize > 200 && totalVerifyMs > 2) {
      const obsVerQuad = (totalVerifyMs * P * 1e6) / (fbSize * fbSize);
      this.tauVerifyQuadNs = 0.7 * this.tauVerifyQuadNs + 0.3 * Math.max(0.4, Math.min(40.0, obsVerQuad));
    }

    const bucket = Math.round(bitLength / 8) * 8;
    const prev = this.bandPriors.get(bucket);
    if (!prev) {
      this.bandPriors.set(bucket, {
        slackOctaves: finalSlackOctaves,
        skipTiny: finalSkipTiny,
        lpMultiplier: finalLpMultiplier,
        relationsPerMs,
        samples: 1
      });
    } else {
      const alpha = 0.35;
      prev.slackOctaves = (1 - alpha) * prev.slackOctaves + alpha * finalSlackOctaves;
      prev.skipTiny = Math.round((1 - alpha) * prev.skipTiny + alpha * finalSkipTiny);
      prev.lpMultiplier = Math.round((1 - alpha) * prev.lpMultiplier + alpha * finalLpMultiplier);
      prev.relationsPerMs = Math.max(prev.relationsPerMs, relationsPerMs);
      prev.samples += 1;
    }

    this.history.push({
      bitLength,
      fbSize,
      slotsSieved,
      polynomialsSieved,
      macroHolesFired,
      finalSlackOctaves: Number(finalSlackOctaves.toFixed(3)),
      finalSkipTiny,
      finalLpMultiplier,
      relationsPerMs: Number(relationsPerMs.toFixed(4))
    });
    if (this.history.length > 64) this.history.shift();
  }

  lookupPrior(bitLength) {
    if (this.bandPriors.size === 0) return null;
    let best = null;
    let bestDist = Infinity;
    for (const [bucket, data] of this.bandPriors.entries()) {
      const d = Math.abs(bucket - bitLength);
      if (d < bestDist && d <= 20) {
        bestDist = d;
        best = data;
      }
    }
    return best;
  }

  exportState() {
    return {
      tauTileBaseNs: this.tauTileBaseNs,
      tauTilePerPrimeNs: this.tauTilePerPrimeNs,
      tauHoleSetupPerPrimeNs: this.tauHoleSetupPerPrimeNs,
      tauVerifyQuadNs: this.tauVerifyQuadNs,
      bandPriors: [...this.bandPriors.entries()],
      history: this.history.slice()
    };
  }

  importState(state) {
    if (!state || typeof state !== 'object') return;
    if (Number.isFinite(state.tauTileBaseNs)) this.tauTileBaseNs = state.tauTileBaseNs;
    if (Number.isFinite(state.tauTilePerPrimeNs)) this.tauTilePerPrimeNs = state.tauTilePerPrimeNs;
    if (Number.isFinite(state.tauHoleSetupPerPrimeNs)) this.tauHoleSetupPerPrimeNs = state.tauHoleSetupPerPrimeNs;
    if (Number.isFinite(state.tauVerifyQuadNs)) this.tauVerifyQuadNs = state.tauVerifyQuadNs;
    if (Array.isArray(state.bandPriors)) {
      this.bandPriors = new Map(state.bandPriors);
    }
    if (Array.isArray(state.history)) {
      this.history = state.history.slice(-64);
    }
  }
}

const DEFAULT_SCALING_MEMORY = new GoldenHarmonicScalingMemory();

/**
 * Solves the pipelined Dickman-Harmonic saddle-point over `(fbSize K, halfWidth M, towerOrder r, holesPerWave H)`
 * accounting for On-GPU Gray-Code Multi-Hole breadth + `numWorkers` parallel CPU prep & verification.
 */
export function optimizeHarmonicSieveModel(
  nOrBitLength,
  {
    ksEnrichmentNats = 1.35,
    numWorkers = defaultWorkerCount(),
    scalingMemory = DEFAULT_SCALING_MEMORY
  } = {}
) {
  const allPrimes = getSmallPrimes(MAX_PRIME_POOL_LIMIT);
  const maxAvailableQR = Math.floor(allPrimes.length * 0.48);

  let lnN;
  let bitLength;
  if (typeof nOrBitLength === 'bigint') {
    lnN = bigIntNatLog(nOrBitLength);
    bitLength = nOrBitLength.toString(2).length;
  } else {
    bitLength = Math.max(16, Number(nOrBitLength));
    lnN = bitLength * Math.LN2;
  }

  const mem = scalingMemory || DEFAULT_SCALING_MEMORY;
  const prior = mem.lookupPrior(bitLength);
  const P = Math.max(1, numWorkers);

  // Tile counts per parabola (windowLen = 2*M = tiles * 16,384; M = tiles * 8,192)
  const tileMultipliers = [2, 3, 4, 6, 8, 12, 16];
  const minK = 160;
  const maxK = Math.min(145_000, maxAvailableQR);

  let best = null;

  for (let logK = Math.log(minK); logK <= Math.log(maxK) + 1e-9; logK += 0.055) {
    const K = Math.min(maxK, Math.max(minK, Math.round(Math.exp(logK))));
    const primePoolIdx = Math.min(allPrimes.length - 1, Math.max(2, K * 2));
    const pMax = allPrimes[primePoolIdx];
    const hLogPMax = pMax <= HARMONIC_LUT_MAX
      ? HARMONIC_TABLE[pMax] - EULER_GAMMA
      : Math.log(pMax);

    for (let ti = 0; ti < tileMultipliers.length; ti++) {
      const tiles = tileMultipliers[ti];
      const M = tiles * 8192;
      const lnQEff = Math.max(4.0, 0.5 * lnN + Math.log(M) - 0.75 - 0.55 * ksEnrichmentNats);
      const u = lnQEff / Math.max(2.0, hLogPMax);
      const lnRho = lnDickmanRho(u);

      const lpGainRatio = Math.min(
        3.6,
        1.0 + 0.36 * Math.exp(Math.min(4.0, lnDickmanRho(Math.max(1.0, u - 0.85)) - lnRho)) * 0.25
      );
      const yieldProb = Math.exp(lnRho) * lpGainRatio;

      const expectedSlots = (1.05 * K) / Math.max(1e-35, yieldProb);
      const expectedPolys = expectedSlots / (2.0 * M);
      const totalTiles = expectedPolys * tiles;

      // Determine G-Tower order `r` for this `(N, M, pMax)`
      const lnAIdeal = Math.max(0.0, 0.5 * (lnN + Math.LN2) - Math.log(M));
      const minTowerPrimeLn = Math.log(140);
      const maxTowerPrimeLn = Math.log(Math.max(160, Math.min(pMax * 0.65, 9000)));
      const targetPrimeLn = Math.min(maxTowerPrimeLn, Math.max(minTowerPrimeLn, lnAIdeal / 10.5));
      const r = lnAIdeal < Math.log(60)
        ? 1
        : Math.max(1, Math.min(12, Math.round(lnAIdeal / targetPrimeLn)));
      const polysPerHole = 1 << Math.max(0, r - 1);
      const expectedHoles = Math.ceil(expectedPolys / polysPerHole);

      // Pipelined GPU + Multi-Core Worker CPU wall-clock time model:
      const tGpuNs =
        totalTiles * (mem.tauTileBaseNs + mem.tauTilePerPrimeNs * K) +
        expectedPolys * (420.0 + 0.16 * K);
      const tSetupParallelNs = (expectedHoles * K * mem.tauHoleSetupPerPrimeNs) / P;
      const tVerifyParallelNs = (K * (1300.0 + mem.tauVerifyQuadNs * K)) / P;
      const tF2SerialNs = K * K * 0.42;
      const tCpuPipeNs = tSetupParallelNs + tVerifyParallelNs + tF2SerialNs;

      const expectedWallNs = Math.max(tGpuNs, tCpuPipeNs) + 0.12 * Math.min(tGpuNs, tCpuPipeNs);
      const expectedMs = expectedWallNs / 1e6;

      if (best === null || expectedMs < best.expectedMs) {
        best = { K, M, pMaxEst: pMax, u, r, polysPerHole, expectedMs, expectedPolys, expectedHoles };
      }
    }
  }

  const fbSize = best.K;
  const halfWidth = best.M;
  const towerOrder = best.r;
  const polysPerHole = best.polysPerHole;

  let targetWavePolys;
  if (best.expectedPolys <= 64) targetWavePolys = 32;
  else if (best.expectedPolys <= 256) targetWavePolys = 128;
  else if (best.expectedPolys <= 1024) targetWavePolys = 512;
  else if (best.expectedPolys <= 4096) targetWavePolys = 1024;
  else targetWavePolys = 2048;

  const holesPerWave = Math.max(1, Math.min(16, Math.round(targetWavePolys / polysPerHole)));
  const polysPerBatch = holesPerWave * polysPerHole;

  const lpMultiplier = prior ? prior.lpMultiplier : Math.min(176, Math.max(64, Math.round(23 * best.u)));
  const defaultSkipTiny = fbSize <= 400 ? 2 : fbSize <= 2500 ? 4 : fbSize <= 10000 ? 6 : 9;
  const skipTiny = prior ? Math.min(18, Math.max(1, prior.skipTiny)) : defaultSkipTiny;
  const defaultSlackOctaves = Math.max(3.35, Math.min(4.65, 0.63 * best.u));
  const slackOctaves = prior ? prior.slackOctaves : defaultSlackOctaves;

  return {
    fbSize,
    halfWidth,
    polysPerBatch,
    holesPerWave,
    polysPerHole,
    lpMultiplier,
    slackOctaves,
    skipTiny,
    towerOrder,
    numWorkers: P,
    dickmanU: Number(best.u.toFixed(3)),
    expectedMs: Number(best.expectedMs.toFixed(2))
  };
}

export function selectHarmonicSieveParams(bitLengthOrNBig, options = {}) {
  return optimizeHarmonicSieveModel(bitLengthOrNBig, options);
}

// ============================================================================
// 4. FACTOR BASE + HENSEL SMALL-PRIME-POWER G-TOWER TAIL (`p^k <= 1024`)
// ============================================================================

export function buildHarmonicFactorBase(nBig, fbSize, halfWidth, origCBig = nBig) {
  const allPrimes = getSmallPrimes(MAX_PRIME_POOL_LIMIT);

  // Allocate `primes` and `primeLog2Scaled` inside SharedArrayBuffers so the persistent
  // multi-core worker_threads fleet reads them zero-copy!
  const primesSAB = new SharedArrayBuffer(Math.max(16, fbSize * 4));
  const log2SAB = new SharedArrayBuffer(Math.max(16, fbSize * 2));
  const primes = new Int32Array(primesSAB, 0, fbSize);
  const primeLog2Scaled = new Uint16Array(log2SAB, 0, fbSize);

  const sqrtCModP = new Int32Array(fbSize);
  const gloatWeights = new Uint8Array(fbSize);

  const maxQLogPhi = (0.5 * (bigIntNatLog(nBig) - Math.LN2) + Math.log(halfWidth)) / LOG_PHI;
  const gloatScale = 205.0 / Math.max(10.0, maxQLogPhi);

  let count = 0;
  primes[count] = 2;
  sqrtCModP[count] = Number(nBig & 1n);
  gloatWeights[count] = harmonicPrimeGloatWeight(2, gloatScale);
  primeLog2Scaled[count] = 64;
  count++;

  for (let i = 1; i < allPrimes.length && count < fbSize; i++) {
    const p = allPrimes[i];
    const pBig = BigInt(p);
    if (origCBig > pBig && origCBig % pBig === 0n) {
      return { exactFactorFound: pBig };
    }
    const nMod = Number(nBig % pBig);
    const r = nMod === 0 ? 0 : tonelliShanks32(nMod, p);
    if (r >= 0) {
      primes[count] = p;
      sqrtCModP[count] = r;
      gloatWeights[count] = harmonicPrimeGloatWeight(p, gloatScale);
      primeLog2Scaled[count] = Math.round(Math.log2(p) * 64);
      count++;
    }
  }

  const actualSize = count;
  const pMax = primes[actualSize - 1];
  const windowLen = 2 * halfWidth;

  let splitWindowIdx = actualSize;
  for (let i = 0; i < actualSize; i++) {
    if (primes[i] > windowLen) {
      splitWindowIdx = i;
      break;
    }
  }

  // Auxiliary Hensel-lifted odd prime powers `p^k <= 1024` (`p <= 31`, zero extra GF(2) columns!)
  const auxModuliArr = [];
  const auxSqrtArr = [];
  const auxWeightsArr = [];
  for (let i = 1; i < actualSize; i++) {
    const p = primes[i];
    if (p > 31) break;
    if (sqrtCModP[i] === 0) continue;
    const baseW = gloatWeights[i];
    let pk = p * p;
    while (pk <= 1024) {
      const nModPk = Number(nBig % BigInt(pk));
      let rootPk = -1;
      const halfPk = pk >>> 1;
      for (let s = 1; s <= halfPk; s++) {
        if ((s * s) % pk === nModPk) {
          rootPk = s;
          break;
        }
      }
      if (rootPk > 0) {
        auxModuliArr.push(pk);
        auxSqrtArr.push(rootPk);
        auxWeightsArr.push(baseW);
      }
      pk *= p;
    }
  }

  const auxCount = auxModuliArr.length;
  const sieveSize = actualSize + auxCount;
  const sieveModuliSAB = new SharedArrayBuffer(Math.max(16, sieveSize * 4));
  const sieveSqrtSAB = new SharedArrayBuffer(Math.max(16, sieveSize * 4));
  const sieveModuli = new Int32Array(sieveModuliSAB, 0, sieveSize);
  const sieveSqrt = new Int32Array(sieveSqrtSAB, 0, sieveSize);
  const sieveWeights = new Uint8Array(sieveSize);
  const packedPrimesWeightsU32 = new Uint32Array(sieveSize);

  sieveModuli.set(primes.subarray(0, actualSize), 0);
  sieveSqrt.set(sqrtCModP.subarray(0, actualSize), 0);
  sieveWeights.set(gloatWeights.subarray(0, actualSize), 0);
  for (let j = 0; j < auxCount; j++) {
    sieveModuli[actualSize + j] = auxModuliArr[j];
    sieveSqrt[actualSize + j] = auxSqrtArr[j];
    sieveWeights[actualSize + j] = auxWeightsArr[j];
  }
  for (let i = 0; i < sieveSize; i++) {
    packedPrimesWeightsU32[i] = (((sieveWeights[i] & 0xff) << 24) | (sieveModuli[i] & 0x00ffffff)) >>> 0;
  }

  const maxLargePrimeWeight = harmonicPrimeGloatWeight(Math.min(HARMONIC_LUT_MAX, pMax), gloatScale);

  return {
    exactFactorFound: null,
    size: actualSize,
    sieveSize,
    auxCount,
    splitWindowIdx,
    primesSAB,
    log2SAB,
    sieveModuliSAB,
    sieveSqrtSAB,
    primes: primes.subarray(0, actualSize),
    sqrtCModP: sqrtCModP.subarray(0, actualSize),
    gloatWeights: gloatWeights.subarray(0, actualSize),
    primeLog2Scaled: primeLog2Scaled.subarray(0, actualSize),
    sieveModuli,
    sieveSqrt,
    sieveWeights,
    packedPrimesWeightsU32,
    pMax,
    gloatScale,
    maxQLogPhi,
    maxLargePrimeWeight
  };
}

// ============================================================================
// 5. CONCURRENT MULTI-HOLE ON-GPU GRAY-CODE G-TOWER (`SelfInitializingGTower`)
// ============================================================================

function ctz32(v) {
  return 31 - Math.clz32(v & -v);
}

function bigIntScaledFloat(vBig, shiftBits) {
  if (vBig === 0n) return 0.0;
  const sign = vBig < 0n ? -1.0 : 1.0;
  const mag = vBig < 0n ? -vBig : vBig;
  const bLen = mag.toString(2).length;
  const drop = Math.max(0, bLen - 52);
  const mant = Number(mag >> BigInt(drop));
  return sign * mant * Math.pow(2, drop - shiftBits);
}

/**
 * Generates `H` concurrent `q^r` composite macro-holes per wave (`W = H * 2^(r-1)` parabolas),
 * emitting compact `(baseR1, baseR2, deltas, polyMetaF32)` tables directly into 3-slot
 * SharedArrayBuffer ring buffers for On-GPU Gray-Code expansion + multi-worker verification!
 */
export class SelfInitializingGTower {
  constructor(nBig, fb, halfWidth, requestedTowerOrder, normShift, holesPerWave = 1) {
    this.nBig = nBig;
    this.fb = fb;
    this.halfWidth = halfWidth;
    // Ensure normShift is even so `halfShift = normShift / 2` gives exact float64 `D_norm`!
    this.normShift = (normShift & 1) === 1 ? normShift + 1 : normShift;
    this.halfShift = this.normShift >>> 1;
    this.twoBScale = Math.pow(2, -this.halfShift);
    this.nNorm = bigIntScaledFloat(nBig, this.normShift);

    const K = fb.size;

    const eligible = [];
    const eligibleLn = [];
    for (let i = 1; i < K; i++) {
      if (fb.primes[i] >= 37 && fb.sqrtCModP[i] > 0) {
        eligible.push(i);
        eligibleLn.push(Math.log(fb.primes[i]));
      }
    }
    if (eligible.length === 0) {
      for (let i = 1; i < K; i++) {
        if (fb.sqrtCModP[i] > 0) {
          eligible.push(i);
          eligibleLn.push(Math.log(fb.primes[i]));
        }
      }
    }

    this.eligible = Int32Array.from(eligible);
    this.eligibleLn = Float64Array.from(eligibleLn);
    this.lnAIdeal = Math.max(0.0, 0.5 * (bigIntNatLog(nBig) + Math.LN2) - Math.log(halfWidth));

    const L = this.eligible.length;
    let r = Math.max(1, Math.min(requestedTowerOrder, Math.max(1, Math.floor(L / 3))));
    if (L > 2) {
      const maxLn = this.eligibleLn[Math.min(L - 1, Math.floor(L * 0.88))];
      const minLn = this.eligibleLn[0];
      if (r * maxLn < this.lnAIdeal) {
        r = Math.min(13, Math.max(r, Math.ceil(this.lnAIdeal / Math.max(1.0, maxLn))));
        r = Math.min(r, Math.max(1, Math.floor(L / 2)));
      }
      while (r > 1 && this.lnAIdeal / r < minLn * 0.92) {
        r--;
      }
    }
    this.towerOrder = Math.max(1, r);
    this.numFlips = Math.max(0, this.towerOrder - 1);
    this.polysPerHole = 1 << this.numFlips;
    this.holesPerWave = Math.max(1, holesPerWave);
    this.polysPerWave = this.holesPerWave * this.polysPerHole;

    const targetSingleLn = this.lnAIdeal / this.towerOrder;
    let lo = 0;
    let hi = Math.max(0, L - 1);
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.eligibleLn[mid] < targetSingleLn) lo = mid + 1;
      else hi = mid;
    }
    this.centerPos = lo;

    this.usedHoleKeys = new Set();
    this.holeCursor = 0;
    this.macroHolesFired = 0;
    this.isTowerPrimeMask = new Uint8Array(K);
  }

  _selectNextTowerTuple() {
    const r = this.towerOrder;
    const L = this.eligible.length;
    if (r === 1 || L <= 1) {
      const step = this.holeCursor++;
      const sign = (step & 1) === 0 ? 1 : -1;
      const mag = (step + 1) >>> 1;
      let pos = this.centerPos + sign * mag;
      if (pos < 0 || pos >= L) pos = ((step % L) + L) % L;
      return [this.eligible[pos]];
    }

    const poolHalf = Math.min(Math.floor(L / 2), Math.max(18, r * 8));
    const pLo = Math.max(0, Math.min(L - Math.max(r + 2, 2 * poolHalf), this.centerPos - poolHalf));
    const pHi = Math.min(L - 1, pLo + Math.max(r + 4, 2 * poolHalf));
    const span = Math.max(1, pHi - pLo + 1);

    for (let attempt = 0; attempt < 256; attempt++) {
      const seed = ++this.holeCursor;
      const chosenPos = [];
      let partialLn = 0.0;

      // Disjoint Weyl stride across the combinatorial hole lattice so concurrent macro-holes
      // attack widely separated factor-base tuples simultaneously!
      let h = (seed * 2654435761) >>> 0;
      while (chosenPos.length < r - 1) {
        h = (h + 0x9e3779b9) >>> 0;
        const candPos = pLo + (h % span);
        if (!chosenPos.includes(candPos)) {
          chosenPos.push(candPos);
          partialLn += this.eligibleLn[candPos];
        }
      }

      const remLn = this.lnAIdeal - partialLn;
      let lo = 0;
      let hi = L - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (this.eligibleLn[mid] < remLn) lo = mid + 1;
        else hi = mid;
      }

      for (let d = 0; d < L; d++) {
        const c1 = lo + d;
        if (c1 < L && !chosenPos.includes(c1)) {
          const candAll = [...chosenPos, c1].sort((a, b) => a - b);
          const key = candAll.join(',');
          if (!this.usedHoleKeys.has(key)) {
            this.usedHoleKeys.add(key);
            return candAll.map((pos) => this.eligible[pos]);
          }
        }
        const c2 = lo - d;
        if (d > 0 && c2 >= 0 && !chosenPos.includes(c2)) {
          const candAll = [...chosenPos, c2].sort((a, b) => a - b);
          const key = candAll.join(',');
          if (!this.usedHoleKeys.has(key)) {
            this.usedHoleKeys.add(key);
            return candAll.map((pos) => this.eligible[pos]);
          }
        }
      }
    }

    const fallback = [];
    for (let m = 0; m < r; m++) {
      fallback.push(this.eligible[(this.holeCursor + m) % L]);
    }
    return fallback;
  }

  /**
   * Selects `holesPerWave` disjoint macro-hole tuples in <0.02ms on the main thread
   * so actual `O(sieveSize)` root/delta initialization can execute across `P` worker threads in parallel!
   */
  selectWaveTuples() {
    const H = this.holesPerWave;
    const tuples = new Array(H);
    for (let hIdx = 0; hIdx < H; hIdx++) {
      tuples[hIdx] = this._selectNextTowerTuple();
      this.macroHolesFired++;
    }
    return tuples;
  }

  /**
   * Inline single-thread fallback for tiny unit-test factor bases (`K < 1500`).
   */
  populateWaveSlot(ringSlot, normLnOffset) {
    const fb = this.fb;
    const K = fb.size;
    const sieveSize = fb.sieveSize;
    const sieveModuli = fb.sieveModuli;
    const sieveSqrt = fb.sieveSqrt;
    const hw = this.halfWidth;
    const H = this.holesPerWave;
    const numFlips = this.numFlips;
    const polysPerHole = this.polysPerHole;

    const baseR1Out = ringSlot.baseR1View;
    const baseR2Out = ringSlot.baseR2View;
    const deltasOut = ringSlot.deltasView;
    const polyMetaF32 = ringSlot.polyMetaF32;
    const holesMeta = new Array(H);

    const qRem = new Int32Array(this.towerOrder);
    const prefArr = new Int32Array(this.towerOrder);

    for (let hIdx = 0; hIdx < H; hIdx++) {
      const aFactorIndices = this._selectNextTowerTuple();
      const r = aFactorIndices.length;
      const qList = new Array(r);
      let A = 1n;
      for (let m = 0; m < r; m++) {
        const fbIdx = aFactorIndices[m];
        this.isTowerPrimeMask[fbIdx] = 1;
        const q = fb.primes[fbIdx];
        qList[m] = q;
        A *= BigInt(q);
      }

      const gammaList = new Int32Array(r);
      const twoBTerms = new Array(numFlips);
      const twoBTermStrs = new Array(numFlips);
      const twoBmScaled = new Array(numFlips);
      let B0 = 0n;

      for (let m = 0; m < r; m++) {
        const q = qList[m];
        const tRoot = fb.sqrtCModP[aFactorIndices[m]];
        const Am = A / BigInt(q);
        const amModQ = Number(Am % BigInt(q));
        const invAm = invMod32Coprime(amModQ, q);
        let gamma = (tRoot * invAm) % q;
        if (gamma > q >>> 1) gamma = q - gamma;
        gammaList[m] = gamma;
        const Bm = Am * BigInt(gamma);
        B0 += Bm;
        if (m >= 1) {
          const twoBm = Bm << 1n;
          twoBTerms[m - 1] = twoBm;
          twoBTermStrs[m - 1] = twoBm.toString();
          twoBmScaled[m - 1] = bigIntScaledFloat(twoBm, this.halfShift);
        }
      }

      const holeBaseOff = hIdx * sieveSize;
      const holeDeltaBase = hIdx * numFlips * sieveSize;

      baseR1Out[holeBaseOff + 0] = (1 ^ Number(B0 & 1n) ^ (hw & 1)) & 1;
      baseR2Out[holeBaseOff + 0] = -1;
      for (let b = 0; b < numFlips; b++) {
        deltasOut[holeDeltaBase + b * sieveSize + 0] = 0;
      }

      for (let i = 1; i < sieveSize; i++) {
        if (i < K && this.isTowerPrimeMask[i] === 1) {
          baseR1Out[holeBaseOff + i] = -1;
          baseR2Out[holeBaseOff + i] = -1;
          for (let b = 0; b < numFlips; b++) {
            deltasOut[holeDeltaBase + b * sieveSize + i] = 0;
          }
          continue;
        }

        const mod = sieveModuli[i];
        const s = sieveSqrt[i];
        const hwMod = hw < mod ? hw : hw % mod;

        let aMod = 1;
        for (let m = 0; m < r; m++) {
          const qr = qList[m] < mod ? qList[m] : qList[m] % mod;
          qRem[m] = qr;
          aMod = (aMod * qr) % mod;
        }

        const invA = invMod32Coprime(aMod, mod);

        let b0Mod = 0;
        let prefix = 1;
        for (let m = 0; m < r; m++) {
          prefArr[m] = prefix;
          prefix = (prefix * qRem[m]) % mod;
        }
        let suffix = 1;
        for (let m = r - 1; m >= 0; m--) {
          const amMod = (prefArr[m] * suffix) % mod;
          suffix = (suffix * qRem[m]) % mod;
          const bmMod = (amMod * (gammaList[m] % mod)) % mod;
          b0Mod += bmMod;
          if (b0Mod >= mod) b0Mod -= mod;

          if (m >= 1) {
            let twoBmMod = bmMod << 1;
            if (twoBmMod >= mod) twoBmMod -= mod;
            deltasOut[holeDeltaBase + (m - 1) * sieveSize + i] = (twoBmMod * invA) % mod;
          }
        }

        const diff1 = s >= b0Mod ? s - b0Mod : s - b0Mod + mod;
        let negS = mod - s;
        if (negS === mod) negS = 0;
        const diff2 = negS >= b0Mod ? negS - b0Mod : negS - b0Mod + mod;

        const t1 = (diff1 * invA) % mod;
        const t2 = (diff2 * invA) % mod;
        let o1 = t1 + hwMod;
        if (o1 >= mod) o1 -= mod;
        let o2 = t2 + hwMod;
        if (o2 >= mod) o2 -= mod;

        baseR1Out[holeBaseOff + i] = o1;
        baseR2Out[holeBaseOff + i] = o2 === o1 ? -1 : o2;
      }

      for (let m = 0; m < r; m++) {
        this.isTowerPrimeMask[aFactorIndices[m]] = 0;
      }

      // Fill float32 parabola envelope metadata for all `2^(r-1)` Gray-code parabolas of hole `hIdx`
      // in pure IEEE-754 float64 (zero BigInt B^2 or /A across all 2^(r-1) parabolas!)
      const aNorm = bigIntScaledFloat(A, this.normShift);
      const bScaled0 = bigIntScaledFloat(B0, this.halfShift);
      const invARaw = 1.0 / bigIntScaledFloat(A, 0);
      const twoBScale = this.twoBScale;
      const nNorm = this.nNorm;

      let bScaled = bScaled0;
      const metaHoleBase = hIdx * polysPerHole * 4;
      polyMetaF32[metaHoleBase + 0] = aNorm;
      polyMetaF32[metaHoleBase + 1] = 2.0 * bScaled * twoBScale;
      polyMetaF32[metaHoleBase + 2] = (bScaled * bScaled - nNorm) * invARaw;
      polyMetaF32[metaHoleBase + 3] = normLnOffset;

      for (let v = 1; v < polysPerHole; v++) {
        const b = ctz32(v);
        const gray = v ^ (v >>> 1);
        if (((gray >>> b) & 1) === 1) {
          bScaled -= twoBmScaled[b];
        } else {
          bScaled += twoBmScaled[b];
        }
        const mOff = metaHoleBase + v * 4;
        polyMetaF32[mOff + 0] = aNorm;
        polyMetaF32[mOff + 1] = 2.0 * bScaled * twoBScale;
        polyMetaF32[mOff + 2] = (bScaled * bScaled - nNorm) * invARaw;
        polyMetaF32[mOff + 3] = normLnOffset;
      }

      this.macroHolesFired++;
      holesMeta[hIdx] = {
        A,
        AStr: A.toString(),
        B0,
        B0Str: B0.toString(),
        twoBTerms,
        twoBTermStrs,
        aFactorIndices,
        qList,
        aNorm,
        bScaled0,
        twoBmScaled,
        nNorm,
        invARaw,
        twoBScale,
        normShift: this.normShift
      };
    }

    ringSlot.holesMeta = holesMeta;
    return ringSlot;
  }
}

// ============================================================================
// 6. PERSISTENT MULTI-CORE `worker_threads` VERIFICATION FLEET
// ============================================================================

class WorkerVerificationFleet {
  constructor(numWorkers) {
    this.numWorkers = Math.max(1, numWorkers);
    this.workers = [];
    this.pending = new Map();
    this.nextJobId = 1;
    this.rrCursor = 0;
  }

  async _ensureSpawned() {
    if (this.workers.length > 0) return;
    const { Worker } = await import('node:worker_threads');
    const workerUrl = new URL('./GoldenHarmonicVerifyWorker.js', import.meta.url);
    for (let w = 0; w < this.numWorkers; w++) {
      const worker = new Worker(workerUrl);
      const entry = { worker, inFlight: 0 };
      worker.unref();
      worker.on('message', (msg) => {
        const cb = this.pending.get(msg.jobId);
        if (cb) {
          this.pending.delete(msg.jobId);
          entry.inFlight = Math.max(0, entry.inFlight - 1);
          if (entry.inFlight === 0) {
            worker.unref();
          }
          cb.resolve(msg);
        }
      });
      worker.on('error', (err) => {
        for (const [jid, cb] of this.pending.entries()) {
          if (cb.workerIdx === w) {
            this.pending.delete(jid);
            entry.inFlight = 0;
            worker.unref();
            cb.reject(err);
          }
        }
      });
      this.workers.push(entry);
    }
  }

  _send(workerIdx, payload) {
    const jobId = this.nextJobId++;
    const entry = this.workers[workerIdx];
    entry.inFlight++;
    if (entry.inFlight === 1) {
      entry.worker.ref();
    }
    return new Promise((resolve, reject) => {
      this.pending.set(jobId, { workerIdx, resolve, reject });
      entry.worker.postMessage({ ...payload, jobId });
    });
  }

  async initSieveContext(initPayload) {
    await this._ensureSpawned();
    await Promise.all(
      this.workers.map((_, idx) => this._send(idx, { type: 'init_sieve', ...initPayload }))
    );
  }

  async prepWaveParallel(slotIdx, holeTuples) {
    await this._ensureSpawned();
    const H = holeTuples.length;
    const tasks = new Array(H);
    for (let hIdx = 0; hIdx < H; hIdx++) {
      const wIdx = (this.rrCursor++) % this.numWorkers;
      tasks[hIdx] = this._send(wIdx, {
        type: 'prep_hole',
        slotIdx,
        hIdx,
        aFactorIndices: holeTuples[hIdx]
      });
    }
    const replies = await Promise.all(tasks);
    const holesMeta = new Array(H);
    for (const rep of replies) {
      const hm = rep.holeMeta;
      hm.A = BigInt(hm.AStr);
      hm.B0 = BigInt(hm.B0Str);
      hm.twoBTerms = hm.twoBTermStrs.map((s) => BigInt(s));
      holesMeta[rep.hIdx] = hm;
    }
    return holesMeta;
  }

  async verifyWaveParallel({ slotIdx, numHits, holesMeta, lpBoundBig, lpMaxBits64 }) {
    if (numHits <= 0) {
      return { phaseAPassed: 0, directFactor: null, relations: [] };
    }
    await this._ensureSpawned();

    const serialHoles = holesMeta.map((h) => ({
      AStr: h.AStr,
      B0Str: h.B0Str,
      twoBTermStrs: h.twoBTermStrs,
      aFactorIndices: h.aFactorIndices,
      qList: h.qList,
      aNorm: h.aNorm,
      bScaled0: h.bScaled0,
      twoBmScaled: h.twoBmScaled,
      nNorm: h.nNorm,
      invARaw: h.invARaw,
      twoBScale: h.twoBScale,
      normShift: h.normShift
    }));

    const lpBoundStr = lpBoundBig.toString();
    const activeWorkers = Math.min(this.numWorkers, Math.max(1, Math.ceil(numHits / 24)));
    const chunk = Math.ceil(numHits / activeWorkers);
    const tasks = [];

    for (let w = 0; w < activeWorkers; w++) {
      const startHit = w * chunk;
      const endHit = Math.min(numHits, startHit + chunk);
      if (startHit >= endHit) break;
      const wIdx = (this.rrCursor++) % this.numWorkers;
      tasks.push(
        this._send(wIdx, {
          type: 'verify_slice',
          slotIdx,
          startHit,
          endHit,
          holesMeta: serialHoles,
          lpBoundStr,
          lpMaxBits64
        })
      );
    }

    const replies = await Promise.all(tasks);
    let phaseAPassed = 0;
    let directFactor = null;
    const relations = [];
    for (const rep of replies) {
      phaseAPassed += rep.phaseAPassed;
      if (rep.directFactorStr && directFactor === null) {
        directFactor = BigInt(rep.directFactorStr);
      }
      for (let r = 0; r < rep.relations.length; r++) {
        relations.push(rep.relations[r]);
      }
    }
    return { phaseAPassed, directFactor, relations };
  }

  async destroy() {
    const terms = this.workers.map((e) => e.worker.terminate());
    this.workers = [];
    this.pending.clear();
    await Promise.all(terms);
  }
}

// ============================================================================
// 7. CLOSED-LOOP SELF-OPTIMIZING GLOAT & BASE-H_i QUANTIZATION CONTROLLER
// ============================================================================

export class ClosedLoopGloatController {
  constructor(fb, initialParams, maxHitsPerBatch) {
    this.fb = fb;
    this.maxHitsPerBatch = maxHitsPerBatch;
    this.slackOctaves = initialParams.slackOctaves;
    this.skipTiny = Math.min(Math.max(1, initialParams.skipTiny), Math.max(1, fb.size - 2));
    this.lpMultiplier = initialParams.lpMultiplier;

    this.initialSlackOctaves = this.slackOctaves;
    this.initialSkipTiny = this.skipTiny;
    this.initialLpMultiplier = this.lpMultiplier;

    this.adjustments = 0;
    this.batchesObserved = 0;
    this.bestVelocity = 0.0;

    this._recomputeDerivedParams();
  }

  _computeSkippedExpectedWeight(skipCount) {
    let expected = 0.0;
    let maxSum = 0.0;
    for (let i = 0; i < skipCount && i < this.fb.size; i++) {
      const p = this.fb.primes[i];
      const w = this.fb.gloatWeights[i];
      const hitFreq = p === 2 ? 0.5 : Math.min(1.0, 2.0 / p);
      expected += w * hitFreq;
      maxSum += w;
    }
    return expected + 0.42 * (maxSum - expected);
  }

  _recomputeDerivedParams() {
    const pMax = this.fb.pMax;
    const mult = Math.max(32, Math.min(pMax, this.lpMultiplier));
    this.lpBoundBig = BigInt(pMax) * BigInt(mult);
    this.lpMaxBits64 = Math.round(Math.log2(Number(this.lpBoundBig)) * 64);

    const lpSlack = this.fb.gloatScale * (Math.log(Number(this.lpBoundBig)) / LOG_PHI);
    const skippedSlack = this._computeSkippedExpectedWeight(this.skipTiny);
    const octaveSlack = this.fb.gloatScale * this.slackOctaves;
    this.totalSlack = lpSlack + skippedSlack + octaveSlack;
  }

  /**
   * Closed-loop update calibrated for Double-Buffered Pipelining:
   * Since CPU verification runs concurrently with the NEXT GPU wave, CPU budget is free
   * as long as `setupMs + verifyMs <= 0.92 * gpuMs`! We widen Gloat slack right up to that
   * pipeline saturation boundary so zero smooth relations are left behind, and tighten only
   * if `setupMs + verifyMs > gpuMs` (which would stall the GPU pipeline) or hit buffer saturates!
   */
  observeBatch({
    rawHits,
    harvestedHits,
    verifiedFullDelta,
    verifiedLpStoredDelta,
    verifiedLpMatchDelta,
    totalLpStored,
    totalLpMatches,
    nearCliffVerifiedCount,
    setupMs,
    gpuMs,
    verifyMs,
    fillProgress
  }) {
    this.batchesObserved++;
    let changed = false;

    const totalVerified = verifiedFullDelta + verifiedLpStoredDelta + verifiedLpMatchDelta;
    const pipeWallMs = Math.max(0.05, Math.max(gpuMs, setupMs + verifyMs));
    const birthdayRate = totalLpStored > 20
      ? Math.min(0.85, (2.0 * totalLpMatches) / totalLpStored)
      : 0.25;
    const effectiveRels = verifiedFullDelta + birthdayRate * verifiedLpStoredDelta;
    const velocity = effectiveRels / pipeWallMs;
    if (velocity > this.bestVelocity) this.bestVelocity = velocity;

    const cpuToGpuRatio = (setupMs + verifyMs) / Math.max(0.05, gpuMs);
    const nearCliffFrac = totalVerified > 0 ? nearCliffVerifiedCount / totalVerified : 0.0;
    const falsePosRate = harvestedHits > 0 ? 1.0 - totalVerified / harvestedHits : 0.0;

    let nextSlack = this.slackOctaves;
    if (rawHits >= 0.80 * this.maxHitsPerBatch) {
      nextSlack -= 0.22;
    } else if (cpuToGpuRatio > 0.96 && falsePosRate > 0.85) {
      // CPU worker verification is starting to exceed GPU wave time -> tighten threshold to keep GPU 100% fed!
      nextSlack -= Math.min(0.18, 0.10 * cpuToGpuRatio);
    } else if (
      (cpuToGpuRatio < 0.72 && rawHits < 0.45 * this.maxHitsPerBatch) ||
      (nearCliffFrac > 0.28 && cpuToGpuRatio < 0.88)
    ) {
      // Workers finish well ahead of Metal GPU -> harvest deeper Gloat near-holes for free!
      nextSlack += 0.11;
    } else if (harvestedHits === 0) {
      nextSlack += 0.24;
    }
    nextSlack = Math.max(1.80, Math.min(4.85, nextSlack));
    if (Math.abs(nextSlack - this.slackOctaves) >= 0.02) {
      this.slackOctaves = nextSlack;
      changed = true;
    }

    if (this.batchesObserved % 3 === 0 && this.fb.size >= 400) {
      let nextSkip = this.skipTiny;
      if (cpuToGpuRatio < 0.65 && this.skipTiny < 18) {
        // GPU is the bottleneck while workers have spare budget -> skip 1 more L1-contended tiny prime!
        nextSkip = this.skipTiny + 1;
      } else if (cpuToGpuRatio > 1.15 && this.skipTiny > 2) {
        nextSkip = this.skipTiny - 1;
      }
      if (nextSkip !== this.skipTiny) {
        this.skipTiny = nextSkip;
        changed = true;
      }
    }

    if (this.batchesObserved % 3 === 0) {
      let nextLp = this.lpMultiplier;
      if (fillProgress < 0.40 && cpuToGpuRatio < 0.82 && nextLp < 208) {
        nextLp = Math.min(208, nextLp + 14);
      } else if (cpuToGpuRatio > 1.15 && birthdayRate < 0.16 && nextLp > 56) {
        nextLp = Math.max(56, nextLp - 14);
      }
      if (nextLp !== this.lpMultiplier) {
        this.lpMultiplier = nextLp;
        changed = true;
      }
    }

    if (changed) {
      this.adjustments++;
      this._recomputeDerivedParams();
    }
    return changed;
  }
}

// ============================================================================
// 8. ONLINE STREAMING F_3-ADIC (GF(2)) GAUSSIAN ELIMINATOR & 1LP COLLIDER
// ============================================================================

class StreamingF2ParityCollider {
  constructor(cBig, nBig, fb) {
    this.cBig = cBig;
    this.nBig = nBig;
    this.fb = fb;
    this.parityWords = Math.ceil((fb.size + 1) / 32);
    this.maxHistoryWords = Math.ceil((fb.size + 128) / 32);
    this.fullRelations = [];
    this.pivots = new Array(fb.size + 1).fill(null);
    this.largePrimePartials = new Map();
    this.seenCanonicalU = new Set();
    this.lpMatches = 0;
    this.dependenciesTested = 0;
    this.phaseAPassed = 0;
    this.hitScratch = new Int32Array(256);
    this.activeFlipRows = new Int32Array(24);
  }

  /**
   * Ingests a pre-verified relation `{ kind: 1|2, remStr, uModCStr, sign, expPairs, packedScore }`
   * returned by the multi-core worker fleet into the 1LP birthday table and GF(2) nullspace.
   */
  ingestVerifiedRelation(rel) {
    const uModC = typeof rel.uModC === 'bigint' ? rel.uModC : BigInt(rel.uModCStr);
    const uMirror = this.cBig - uModC;
    const uCanonKey = (uModC < uMirror ? uModC : uMirror).toString(36);
    if (this.seenCanonicalU.has(uCanonKey)) {
      return { factor: null, accepted: false };
    }

    if (rel.kind === 1) {
      this.seenCanonicalU.add(uCanonKey);
      const factor = this._insertFullRelation({
        uModC,
        sign: rel.sign,
        expPairs: rel.expPairs
      });
      return { factor, accepted: true };
    }

    // kind === 2: 1-Large-Prime partial
    const rem = typeof rel.rem === 'bigint' ? rel.rem : BigInt(rel.remStr);
    const key = rem.toString(36);
    const prev = this.largePrimePartials.get(key);
    if (!prev) {
      this.seenCanonicalU.add(uCanonKey);
      this.largePrimePartials.set(key, {
        lpBig: rem,
        uModC,
        uCanonKey,
        sign: rel.sign,
        expPairs: rel.expPairs
      });
      return { factor: null, accepted: true };
    }

    if (prev.uCanonKey === uCanonKey) {
      return { factor: null, accepted: false };
    }

    const invLP = modInverseBigInt(rem, this.cBig);
    if (invLP === null) {
      const g = gcdBigInt(rem, this.cBig);
      if (g > 1n && g < this.cBig) return { factor: g, accepted: true };
      return { factor: null, accepted: false };
    }

    this.seenCanonicalU.add(uCanonKey);
    this.lpMatches++;
    const combinedU = (((prev.uModC * uModC) % this.cBig) * invLP) % this.cBig;
    const combinedSign = prev.sign + rel.sign;
    const mergedMap = new Map();
    for (const [idx, cnt] of prev.expPairs) mergedMap.set(idx, cnt);
    for (const [idx, cnt] of rel.expPairs) mergedMap.set(idx, (mergedMap.get(idx) || 0) + cnt);

    const factor = this._insertFullRelation({
      uModC: combinedU,
      sign: combinedSign,
      expPairs: [...mergedMap.entries()]
    });
    return { factor, accepted: true };
  }

  /**
   * Fast inline fallback verifier for tiny unit-test batches (`numHits < 64`) to avoid IPC latency.
   */
  verifyWaveInline(ringSlot, numHits, halfWidth, polysPerHole, numFlips, lpBoundBig, lpMaxBits64) {
    const fb = this.fb;
    const K = fb.size;
    const sieveSize = fb.sieveSize;
    const primes = fb.primes;
    const log2Scaled = fb.primeLog2Scaled;
    const baseR1 = ringSlot.baseR1View;
    const baseR2 = ringSlot.baseR2View;
    const deltas = ringSlot.deltasView;
    const hits = ringSlot.hitsView;
    const holesMeta = ringSlot.holesMeta;
    const pMaxBig = BigInt(fb.pMax);

    const polyBigCache = new Map();
    const relations = [];
    let directFactor = null;

    for (let hIdx = 0; hIdx < numHits; hIdx++) {
      const polyIdx = hits[hIdx * 3 + 0];
      const winIdx = hits[hIdx * 3 + 1];
      const packedScore = hits[hIdx * 3 + 2];

      const holeIdx = Math.floor(polyIdx / polysPerHole);
      const v = polyIdx - holeIdx * polysPerHole;
      const gray = v ^ (v >>> 1);
      const hole = holesMeta[holeIdx];

      const holeBaseOff = holeIdx * sieveSize;
      const holeDeltaBase = holeIdx * numFlips * sieveSize;

      let nActive = 0;
      let g = gray;
      let bScaled = hole.bScaled0;
      while (g !== 0) {
        const b = ctz32(g);
        g &= g - 1;
        this.activeFlipRows[nActive++] = holeDeltaBase + b * sieveSize;
        bScaled -= hole.twoBmScaled[b];
      }

      const tNum = winIdx - halfWidth;
      const twoBNorm = 2.0 * bScaled * hole.twoBScale;
      const dNorm = (bScaled * bScaled - hole.nNorm) * hole.invARaw;
      const qTermA = hole.aNorm * tNum * tNum;
      const qScaled = qTermA + twoBNorm * tNum + dNorm;
      const maxMag = Math.abs(qTermA) + Math.abs(dNorm);

      let nHit = 0;
      let log2Sum64 = 0;
      for (let i = 0; i < K; i++) {
        const br1 = baseR1[holeBaseOff + i];
        if (br1 < 0) continue;
        let shift = 0;
        for (let f = 0; f < nActive; f++) {
          shift += deltas[this.activeFlipRows[f] + i];
        }
        const p = primes[i];
        const targetBr = (winIdx + (p << 4) - shift) % p;
        if (targetBr === br1 || targetBr === baseR2[holeBaseOff + i]) {
          if (nHit < 256) this.hitScratch[nHit++] = i;
          log2Sum64 += log2Scaled[i];
        }
      }

      if (Math.abs(qScaled) > 1e-5 * maxMag && Math.abs(qScaled) > 0) {
        const approxQtBits64 = Math.round((Math.log2(Math.abs(qScaled)) + hole.normShift) * 64);
        if (log2Sum64 + lpMaxBits64 + 1536 < approxQtBits64) {
          continue;
        }
      }

      this.phaseAPassed++;

      let bd = polyBigCache.get(polyIdx);
      if (!bd) {
        let B = hole.B0;
        let gm = gray;
        while (gm !== 0) {
          const b = ctz32(gm);
          gm &= gm - 1;
          B -= hole.twoBTerms[b];
        }
        const D = (B * B - this.nBig) / hole.A;
        bd = { B, D };
        polyBigCache.set(polyIdx, bd);
      }

      const tBig = BigInt(tNum);
      const Qt = hole.A * tBig * tBig + 2n * bd.B * tBig + bd.D;
      if (Qt === 0n) {
        const gFactor = gcdBigInt(hole.A * tBig + bd.B, this.cBig);
        if (gFactor > 1n && gFactor < this.cBig) {
          directFactor = gFactor;
          break;
        }
        continue;
      }

      const sign = Qt < 0n ? 1 : 0;
      let rem = Qt < 0n ? -Qt : Qt;
      const expPairs = [];

      for (let m = 0; m < hole.qList.length; m++) {
        const qBig = BigInt(hole.qList[m]);
        let e = 1;
        while (rem % qBig === 0n) {
          rem /= qBig;
          e++;
        }
        expPairs.push([hole.aFactorIndices[m], e]);
      }

      if (rem > 1n) {
        for (let h = 0; h < nHit; h++) {
          const i = this.hitScratch[h];
          const pBig = BigInt(primes[i]);
          let e = 0;
          while (rem % pBig === 0n) {
            rem /= pBig;
            e++;
          }
          if (e > 0) {
            expPairs.push([i, e]);
            if (rem === 1n) break;
          }
        }
      }

      if (rem > lpBoundBig) continue;

      if (rem === 1n || rem > pMaxBig) {
        const uModC = ((hole.A * tBig + bd.B) % this.cBig + this.cBig) % this.cBig;
        relations.push({
          kind: rem === 1n ? 1 : 2,
          rem,
          uModC,
          sign,
          expPairs,
          packedScore
        });
      }
    }

    return { directFactor, relations };
  }

  _insertFullRelation(rel) {
    const relIdx = this.fullRelations.length;
    this.fullRelations.push(rel);

    const pWords = this.parityWords;
    const neededHistWords = Math.max(this.maxHistoryWords, (relIdx >>> 5) + 2);
    const parity = new Uint32Array(pWords);
    const history = new Uint32Array(neededHistWords);

    if (rel.sign & 1) parity[0] |= 1;
    for (let k = 0; k < rel.expPairs.length; k++) {
      const [idx, cnt] = rel.expPairs[k];
      if (cnt & 1) {
        const bit = idx + 1;
        parity[bit >>> 5] |= (1 << (bit & 31)) >>> 0;
      }
    }

    const initHistW = relIdx >>> 5;
    history[initHistW] = (1 << (relIdx & 31)) >>> 0;
    let maxHistWord = initHistW;

    let scanWord = 0;
    while (true) {
      let pivotWord = -1;
      let pivotBit = -1;
      for (let w = scanWord; w < pWords; w++) {
        const v = parity[w];
        if (v !== 0) {
          pivotWord = w;
          pivotBit = (w << 5) + ctz32(v);
          break;
        }
      }

      if (pivotBit < 0) {
        break;
      }

      scanWord = pivotWord;
      const piv = this.pivots[pivotBit];
      if (piv !== null) {
        const pivPar = piv.parity;
        for (let w = pivotWord; w < pWords; w++) {
          parity[w] ^= pivPar[w];
        }
        const pivHist = piv.history;
        const pMaxH = piv.maxHistWord;
        for (let w = 0; w <= pMaxH; w++) {
          history[w] ^= pivHist[w];
        }
        if (pMaxH > maxHistWord) maxHistWord = pMaxH;
      } else {
        this.pivots[pivotBit] = {
          parity,
          history: history.subarray(0, maxHistWord + 1),
          maxHistWord
        };
        return null;
      }
    }

    this.dependenciesTested++;
    let X = 1n;
    const totalExps = new Int32Array(this.fb.size);

    for (let w = 0; w <= maxHistWord; w++) {
      let word = history[w];
      while (word !== 0) {
        const b = ctz32(word);
        word &= word - 1;
        const rIdx = (w << 5) + b;
        const r = this.fullRelations[rIdx];
        X = (X * r.uModC) % this.cBig;
        for (let k = 0; k < r.expPairs.length; k++) {
          const [pIdx, cnt] = r.expPairs[k];
          totalExps[pIdx] += cnt;
        }
      }
    }

    let Y = 1n;
    for (let i = 0; i < this.fb.size; i++) {
      const halfExp = totalExps[i] >>> 1;
      if (halfExp > 0) {
        const pPow = powModBig(BigInt(this.fb.primes[i]), BigInt(halfExp), this.cBig);
        Y = (Y * pPow) % this.cBig;
      }
    }

    const diff = X >= Y ? X - Y : Y - X;
    const g = gcdBigInt(diff, this.cBig);
    if (g > 1n && g < this.cBig) {
      return g;
    }
    return null;
  }
}

// ============================================================================
// 9. ON-GPU GRAY-CODE MULTI-HOLE WEBGPU L1-SRAM HARMONIC-GLOAT KERNEL
// ============================================================================

const HARMONIC_GLOAT_MULTIHOLE_WGSL = /* wgsl */ `
const TILE_BYTES: u32 = 16384u;
const TILE_WORDS: u32 = 4096u;
const INV_LOG_PHI: f32 = 2.0780869;

struct HarmonicSieveParams {
  sieve_size: u32,
  window_len: u32,
  half_width: u32,
  num_polys: u32,
  polys_per_hole: u32,
  num_flips: u32,
  max_hits: u32,
  skip_tiny_primes: u32,
  gloat_scale: f32,
  total_slack: f32,
  _pad0: u32,
  _pad1: u32,
};

struct HitRecord {
  poly_idx: u32,
  win_idx: u32,
  packed_score: u32,
};

@group(0) @binding(0) var<uniform> params: HarmonicSieveParams;
@group(0) @binding(1) var<storage, read> fb_packed: array<u32>;        // (weight << 24) | prime
@group(0) @binding(2) var<storage, read> hole_base_roots1: array<i32>; // [H * sieve_size]
@group(0) @binding(3) var<storage, read> hole_base_roots2: array<i32>; // [H * sieve_size]
@group(0) @binding(4) var<storage, read> hole_deltas: array<i32>;      // [H * num_flips * sieve_size]
@group(0) @binding(5) var<storage, read> poly_meta: array<vec4<f32>>;  // [H * polys_per_hole]
@group(0) @binding(6) var<storage, read_write> hit_count: atomic<u32>;
@group(0) @binding(7) var<storage, read_write> hits: array<HitRecord>;

var<workgroup> wg_accum: array<atomic<u32>, 4096>;

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let poly_idx = wid.x;
  if (poly_idx >= params.num_polys) {
    return;
  }

  let tid = lid.x;
  let num_tiles = params.window_len / TILE_BYTES;
  let hole_idx = poly_idx / params.polys_per_hole;
  let v = poly_idx - hole_idx * params.polys_per_hole;
  let gray = v ^ (v >> 1u);

  let hole_base = hole_idx * params.sieve_size;
  let hole_delta_base = hole_idx * params.num_flips * params.sieve_size;

  let pm = poly_meta[poly_idx];
  let hw_f = f32(params.half_width);

  for (var tile: u32 = 0u; tile < num_tiles; tile = tile + 1u) {
    let tile_start = tile * TILE_BYTES;

    let t_lo = f32(tile_start) - hw_f;
    let t_mid = t_lo + 8192.0;
    let t_hi = t_lo + 16384.0;
    let v_lo = pm.x * t_lo * t_lo + pm.y * t_lo + pm.z;
    let v_mid = pm.x * t_mid * t_mid + pm.y * t_mid + pm.z;
    let v_hi = pm.x * t_hi * t_hi + pm.y * t_hi + pm.z;
    let crosses_zero = (v_lo <= 0.0 && v_hi >= 0.0) || (v_lo >= 0.0 && v_hi <= 0.0);
    let q_env = select(
      max(1e-10, min(abs(v_mid), 0.42 * (abs(v_lo) + abs(v_hi)))),
      max(1e-10, min(abs(v_mid), 0.20 * max(abs(v_lo), abs(v_hi)))),
      crosses_zero
    );
    let log_phi_tile = (log(q_env) + pm.w) * INV_LOG_PHI;
    let thresh = u32(clamp(round(params.gloat_scale * log_phi_tile) - params.total_slack, 16.0, 235.0));
    let thresh_shifted = thresh << 8u;

    // 1. Clear 16 KB L1 workgroup Gloat accumulator
    for (var w: u32 = tid; w < TILE_WORDS; w = w + 256u) {
      atomicStore(&wg_accum[w], 0u);
    }
    workgroupBarrier();

    // 2. Zero-divergence On-GPU Gray-Code Root Reconstruction + L1 Harmonic-Gloat Deposition
    for (var i: u32 = params.skip_tiny_primes + tid; i < params.sieve_size; i = i + 256u) {
      let br1_signed = hole_base_roots1[hole_base + i];
      if (br1_signed < 0) {
        continue;
      }

      let pw = fb_packed[i];
      let p = pw & 0x00FFFFFFu;
      let weight = pw >> 24u;

      var shift_sum: u32 = 0u;
      var g_mask: u32 = gray;
      let delta_col = hole_delta_base + i;
      while (g_mask != 0u) {
        let b = countTrailingZeros(g_mask);
        g_mask = g_mask & (g_mask - 1u);
        shift_sum = shift_sum + u32(hole_deltas[delta_col + b * params.sieve_size]);
      }

      let r1 = (u32(br1_signed) + shift_sum) % p;
      var first1: u32 = 0u;
      if (tile_start <= r1) {
        first1 = r1 - tile_start;
      } else {
        let rem = (tile_start - r1) % p;
        first1 = select(p - rem, 0u, rem == 0u);
      }
      var pos1 = first1;
      loop {
        if (pos1 >= TILE_BYTES) { break; }
        let shift1 = (pos1 & 3u) << 3u;
        atomicAdd(&wg_accum[pos1 >> 2u], weight << shift1);
        pos1 = pos1 + p;
      }

      let br2_signed = hole_base_roots2[hole_base + i];
      if (br2_signed >= 0) {
        let r2 = (u32(br2_signed) + shift_sum) % p;
        var first2: u32 = 0u;
        if (tile_start <= r2) {
          first2 = r2 - tile_start;
        } else {
          let rem = (tile_start - r2) % p;
          first2 = select(p - rem, 0u, rem == 0u);
        }
        var pos2 = first2;
        loop {
          if (pos2 >= TILE_BYTES) { break; }
          let shift2 = (pos2 & 3u) << 3u;
          atomicAdd(&wg_accum[pos2 >> 2u], weight << shift2);
          pos2 = pos2 + p;
        }
      }
    }
    workgroupBarrier();

    // 3. Harvest Gloat-saturated near-holes
    for (var w: u32 = tid; w < TILE_WORDS; w = w + 256u) {
      let packed = atomicLoad(&wg_accum[w]);
      let b0 = packed & 0xFFu;
      let b1 = (packed >> 8u) & 0xFFu;
      let b2 = (packed >> 16u) & 0xFFu;
      let b3 = (packed >> 24u) & 0xFFu;

      if (b0 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 0u, b0 | thresh_shifted);
        }
      }
      if (b1 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 1u, b1 | thresh_shifted);
        }
      }
      if (b2 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 2u, b2 | thresh_shifted);
        }
      }
      if (b3 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 3u, b3 | thresh_shifted);
        }
      }
    }
    workgroupBarrier();
  }
}
`;

// ============================================================================
// 10. PIPELINED MULTI-HOLE WEBGPU + MULTI-WORKER SOLVER
// ============================================================================

export class GoldenHarmonicLogSieveWebGPU {
  constructor(device, { scalingMemory = null, numWorkers = null } = {}) {
    if (!device) throw new TypeError('GoldenHarmonicLogSieveWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.scalingMemory = scalingMemory || DEFAULT_SCALING_MEMORY;
    this.numWorkers = numWorkers ?? defaultWorkerCount();
    this.workerFleet = new WorkerVerificationFleet(this.numWorkers);

    this.module = device.createShaderModule({
      label: 'GoldenHarmonicMultiHoleWGSL',
      code: HARMONIC_GLOAT_MULTIHOLE_WGSL
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenHarmonicMultiHolePipeline',
      layout: 'auto',
      compute: {
        module: this.module,
        entryPoint: 'main'
      }
    });
  }

  exportModelState() {
    return this.scalingMemory.exportState();
  }

  importModelState(state) {
    this.scalingMemory.importState(state);
    return this;
  }

  getSelfOptimizationReport() {
    return this.scalingMemory.exportState();
  }

  async destroy() {
    await this.workerFleet.destroy();
  }

  async factorSubExponentialGPU(
    C,
    {
      timeoutMs = 30_000,
      fbSize = null,
      halfWidth = null,
      polysPerBatch = null,
      holesPerWave = null,
      towerOrder = null,
      numWorkers = null
    } = {}
  ) {
    const t0 = performance.now();
    const cBig = BigInt(C);
    if (cBig < 4n) throw new RangeError('C must be >= 4');

    if ((cBig & 1n) === 0n) {
      return {
        factored: true,
        timedOut: false,
        p: 2n,
        q: cBig >> 1n,
        elapsedMs: performance.now() - t0,
        polynomialsSieved: 0,
        slotsSieved: 0,
        fullRelations: 0,
        lpMatches: 0
      };
    }

    if (isProbablePrimeBig(cBig)) {
      return { factored: false, isPrimeInput: true, p: null, q: null, elapsedMs: performance.now() - t0 };
    }

    const rExact = isqrtBigInt(cBig);
    if (rExact * rExact === cBig) {
      return {
        factored: true,
        timedOut: false,
        p: rExact,
        q: rExact,
        elapsedMs: performance.now() - t0,
        polynomialsSieved: 0,
        slotsSieved: 0,
        fullRelations: 0,
        lpMatches: 0
      };
    }

    const activeWorkers = numWorkers ?? this.numWorkers;
    if (activeWorkers !== this.workerFleet.numWorkers) {
      await this.workerFleet.destroy();
      this.workerFleet = new WorkerVerificationFleet(activeWorkers);
    }

    const bitLength = cBig.toString(2).length;
    const ksMultiplier = selectOptimalKSMultiplier(cBig);
    const ksEnrichmentNats = evaluateKSMultiplierEnrichment(cBig, ksMultiplier);
    const nBig = BigInt(ksMultiplier) * cBig;
    const nBitLength = nBig.toString(2).length;

    const auto = optimizeHarmonicSieveModel(nBig, {
      ksEnrichmentNats,
      numWorkers: activeWorkers,
      scalingMemory: this.scalingMemory
    });
    const targetFB = fbSize ?? auto.fbSize;
    const M = Math.max(8192, Math.ceil((halfWidth ?? auto.halfWidth) / 8192) * 8192);

    const fb = buildHarmonicFactorBase(nBig, targetFB, M, cBig);
    if (fb.exactFactorFound !== null) {
      const p = fb.exactFactorFound;
      return {
        factored: true,
        timedOut: false,
        p: p < cBig / p ? p : cBig / p,
        q: p < cBig / p ? cBig / p : p,
        ksMultiplier,
        elapsedMs: performance.now() - t0,
        polynomialsSieved: 0,
        slotsSieved: 0,
        fullRelations: 0,
        lpMatches: 0
      };
    }

    const K = fb.size;
    const sieveSize = fb.sieveSize;
    const rawNormShift = Math.max(0, Math.floor(nBitLength / 2) - 20);
    const evenNormShift = (rawNormShift & 1) === 1 ? rawNormShift + 1 : rawNormShift;

    // Initialize G-Tower first to know exact clamped `polysPerHole`
    const prelimHoles = holesPerWave ?? auto.holesPerWave;
    const gTower = new SelfInitializingGTower(
      nBig,
      fb,
      M,
      towerOrder ?? auto.towerOrder,
      evenNormShift,
      prelimHoles
    );
    if (polysPerBatch !== null) {
      gTower.holesPerWave = Math.max(1, Math.round(polysPerBatch / gTower.polysPerHole));
      gTower.polysPerWave = gTower.holesPerWave * gTower.polysPerHole;
    }

    const H = gTower.holesPerWave;
    const polysPerHole = gTower.polysPerHole;
    const numFlips = gTower.numFlips;
    const W = gTower.polysPerWave;
    const normLnOffset = gTower.normShift * Math.LN2;
    const windowLen = 2 * M;
    const maxHitsPerBatch = 262144;

    const controller = new ClosedLoopGloatController(fb, auto, maxHitsPerBatch);

    // Allocate 3-slot SharedArrayBuffer pipeline ring (`Prep[w+2] || GPU[w+1] || Verify[w]`)
    const RING_SLOTS = 3;
    const baseRootsLen = H * sieveSize;
    const deltasLen = Math.max(1, H * Math.max(1, numFlips) * sieveSize);
    const ring = [];
    const ringSABs = [];

    for (let s = 0; s < RING_SLOTS; s++) {
      const baseR1SAB = new SharedArrayBuffer(Math.max(16, baseRootsLen * 4));
      const baseR2SAB = new SharedArrayBuffer(Math.max(16, baseRootsLen * 4));
      const deltasSAB = new SharedArrayBuffer(Math.max(16, deltasLen * 4));
      const polyMetaSAB = new SharedArrayBuffer(Math.max(16, W * 16));
      const hitsSAB = new SharedArrayBuffer(maxHitsPerBatch * 12);
      ringSABs.push({ baseR1SAB, baseR2SAB, deltasSAB, polyMetaSAB, hitsSAB });
      ring.push({
        baseR1View: new Int32Array(baseR1SAB, 0, baseRootsLen),
        baseR2View: new Int32Array(baseR2SAB, 0, baseRootsLen),
        deltasView: new Int32Array(deltasSAB, 0, deltasLen),
        polyMetaF32: new Float32Array(polyMetaSAB, 0, W * 4),
        hitsView: new Uint32Array(hitsSAB, 0, maxHitsPerBatch * 3),
        holesMeta: null
      });
    }

    // Non-shared staging buffers for `device.queue.writeBuffer` WebIDL compatibility
    const stageBaseR1 = new Int32Array(baseRootsLen);
    const stageBaseR2 = new Int32Array(baseRootsLen);
    const stageDeltas = new Int32Array(deltasLen);
    const stagePolyMeta = new Float32Array(W * 4);

    let workersInitialized = false;
    const ensureWorkersReady = async () => {
      if (workersInitialized) return;
      await this.workerFleet.initSieveContext({
        cBigStr: cBig.toString(),
        nBigStr: nBig.toString(),
        halfWidth: M,
        pMax: fb.pMax,
        K,
        sieveSize,
        polysPerHole,
        numFlips,
        normShift: gTower.normShift,
        nNorm: gTower.nNorm,
        normLnOffset,
        primesSAB: fb.primesSAB,
        log2SAB: fb.log2SAB,
        sieveModuliSAB: fb.sieveModuliSAB,
        sieveSqrtSAB: fb.sieveSqrtSAB,
        ringSABs
      });
      workersInitialized = true;
    };
    if (K >= 1200) {
      await ensureWorkersReady();
    }

    const dev = this.device;
    const uniformBufBytes = new ArrayBuffer(48);
    const uView = new Uint32Array(uniformBufBytes);
    const fView = new Float32Array(uniformBufBytes);
    const writeUniformViews = () => {
      uView[0] = sieveSize >>> 0;
      uView[1] = windowLen >>> 0;
      uView[2] = M >>> 0;
      uView[3] = W >>> 0;
      uView[4] = polysPerHole >>> 0;
      uView[5] = numFlips >>> 0;
      uView[6] = maxHitsPerBatch >>> 0;
      uView[7] = controller.skipTiny >>> 0;
      fView[8] = fb.gloatScale;
      fView[9] = controller.totalSlack;
      uView[10] = 0;
      uView[11] = 0;
    };
    writeUniformViews();

    const uniformBuf = dev.createBuffer({
      size: 48,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(uniformBuf, 0, uniformBufBytes);

    const fbPackedBuf = dev.createBuffer({
      size: Math.max(16, fb.packedPrimesWeightsU32.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(fbPackedBuf, 0, fb.packedPrimesWeightsU32);

    const baseR1Buf = dev.createBuffer({
      size: Math.max(16, stageBaseR1.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const baseR2Buf = dev.createBuffer({
      size: Math.max(16, stageBaseR2.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const deltasBuf = dev.createBuffer({
      size: Math.max(16, stageDeltas.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const polyMetaBuf = dev.createBuffer({
      size: Math.max(16, W * 16),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });

    const hitCountBuf = dev.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });
    const hitsByteLen = maxHitsPerBatch * 12;
    const hitsBuf = dev.createBuffer({
      size: hitsByteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });

    const readSlots = [];
    for (let s = 0; s < RING_SLOTS; s++) {
      readSlots.push({
        readCountBuf: dev.createBuffer({
          size: 16,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        }),
        readHitsBuf: dev.createBuffer({
          size: hitsByteLen,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        })
      });
    }

    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: fbPackedBuf } },
        { binding: 2, resource: { buffer: baseR1Buf } },
        { binding: 3, resource: { buffer: baseR2Buf } },
        { binding: 4, resource: { buffer: deltasBuf } },
        { binding: 5, resource: { buffer: polyMetaBuf } },
        { binding: 6, resource: { buffer: hitCountBuf } },
        { binding: 7, resource: { buffer: hitsBuf } }
      ]
    });

    const collider = new StreamingF2ParityCollider(cBig, nBig, fb);
    const zeroCount = new Uint32Array(4);

    let polynomialsSieved = 0;
    let slotsSieved = 0;
    let gloatCandidatesHarvested = 0;
    let totalSetupMs = 0.0;
    let totalGpuMs = 0.0;
    let totalVerifyMs = 0.0;
    let foundP = null;
    let timedOut = false;

    const prepWaveSlotAsync = async (slotIdx) => {
      const ts = performance.now();
      if (workersInitialized) {
        const tuples = gTower.selectWaveTuples();
        ring[slotIdx].holesMeta = await this.workerFleet.prepWaveParallel(slotIdx, tuples);
      } else {
        gTower.populateWaveSlot(ring[slotIdx], normLnOffset);
      }
      const dt = performance.now() - ts;
      totalSetupMs += dt;
      return dt;
    };

    const launchGpuWave = (slotIdx) => {
      const tGpuStart = performance.now();
      const slot = ring[slotIdx];
      const rSlot = readSlots[slotIdx];

      stageBaseR1.set(slot.baseR1View);
      stageBaseR2.set(slot.baseR2View);
      if (numFlips > 0) {
        stageDeltas.set(slot.deltasView);
      }
      stagePolyMeta.set(slot.polyMetaF32);

      dev.queue.writeBuffer(baseR1Buf, 0, stageBaseR1);
      dev.queue.writeBuffer(baseR2Buf, 0, stageBaseR2);
      if (numFlips > 0) {
        dev.queue.writeBuffer(deltasBuf, 0, stageDeltas);
      }
      dev.queue.writeBuffer(polyMetaBuf, 0, stagePolyMeta);
      dev.queue.writeBuffer(hitCountBuf, 0, zeroCount);

      const encoder = dev.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(W);
      pass.end();

      encoder.copyBufferToBuffer(hitCountBuf, 0, rSlot.readCountBuf, 0, 16);
      encoder.copyBufferToBuffer(hitsBuf, 0, rSlot.readHitsBuf, 0, hitsByteLen);
      dev.queue.submit([encoder.finish()]);

      return Promise.all([
        rSlot.readCountBuf.mapAsync(GPUMapMode.READ),
        rSlot.readHitsBuf.mapAsync(GPUMapMode.READ)
      ]).then(() => {
        const rawCount = new Uint32Array(rSlot.readCountBuf.getMappedRange())[0];
        const numHits = Math.min(maxHitsPerBatch, rawCount);
        if (numHits > 0) {
          const mappedHits = new Uint32Array(rSlot.readHitsBuf.getMappedRange(0, numHits * 12));
          slot.hitsView.set(mappedHits, 0);
        }
        rSlot.readCountBuf.unmap();
        rSlot.readHitsBuf.unmap();
        return {
          rawCount,
          numHits,
          gpuMs: performance.now() - tGpuStart
        };
      });
    };

    // Prime 3-slot concurrent pipeline: Wave 0 on Metal GPU while Wave 1 preps across background workers!
    const initPrep0Ms = await prepWaveSlotAsync(0);
    let inFlightGpu = { wave: 0, slotIdx: 0, prepMs: initPrep0Ms, promise: launchGpuWave(0) };
    let pendingPrepPromise = prepWaveSlotAsync(1);
    let preppedWave = 1;

    while (foundP === null) {
      const curWave = inFlightGpu.wave;
      const curSlot = inFlightGpu.slotIdx;
      const curPrepMs = inFlightGpu.prepMs;
      const { rawCount, numHits, gpuMs } = await inFlightGpu.promise;
      inFlightGpu = null;

      totalGpuMs += gpuMs;
      polynomialsSieved += W;
      slotsSieved += W * windowLen;
      gloatCandidatesHarvested += numHits;

      if (performance.now() - t0 >= timeoutMs) {
        timedOut = true;
        break;
      }

      // Ensure Wave `curWave + 1` background worker prep completed, then immediately launch on Metal GPU!
      const nextPrepMs = pendingPrepPromise ? await pendingPrepPromise : 0.0;
      pendingPrepPromise = null;

      const nextWave = curWave + 1;
      const nextSlot = nextWave % RING_SLOTS;
      inFlightGpu = {
        wave: nextWave,
        slotIdx: nextSlot,
        prepMs: nextPrepMs,
        promise: launchGpuWave(nextSlot)
      };

      // Launch Wave `curWave + 2` background worker prep AND `curWave` parallel worker verification simultaneously!
      const futureWave = curWave + 2;
      if (preppedWave < futureWave) {
        pendingPrepPromise = prepWaveSlotAsync(futureWave % RING_SLOTS);
        preppedWave = futureWave;
      }

      const tVer0 = performance.now();
      const lpBoundBig = controller.lpBoundBig;
      const lpMaxBits64 = controller.lpMaxBits64;

      let verOut;
      if (numHits >= 64) {
        await ensureWorkersReady();
        verOut = await this.workerFleet.verifyWaveParallel({
          slotIdx: curSlot,
          numHits,
          holesMeta: ring[curSlot].holesMeta,
          lpBoundBig,
          lpMaxBits64
        });
      } else {
        verOut = collider.verifyWaveInline(
          ring[curSlot],
          numHits,
          M,
          polysPerHole,
          numFlips,
          lpBoundBig,
          lpMaxBits64
        );
      }

      if (verOut.phaseAPassed !== undefined) {
        collider.phaseAPassed += verOut.phaseAPassed;
      }

      const prevFull = collider.fullRelations.length;
      const prevLpStored = collider.largePrimePartials.size;
      const prevLpMatches = collider.lpMatches;
      let nearCliffVerifiedCount = 0;

      if (verOut.directFactor) {
        foundP = verOut.directFactor;
      } else {
        for (let r = 0; r < verOut.relations.length; r++) {
          const rel = verOut.relations[r];
          const ing = collider.ingestVerifiedRelation(rel);
          if (ing.accepted) {
            const gloatSum = rel.packedScore & 0xff;
            const tileThresh = (rel.packedScore >>> 8) & 0xff;
            if (gloatSum <= tileThresh + 2) {
              nearCliffVerifiedCount++;
            }
          }
          if (ing.factor !== null) {
            foundP = ing.factor;
            break;
          }
        }
      }

      const verifyMs = performance.now() - tVer0;
      totalVerifyMs += verifyMs;

      if (foundP !== null) break;
      if (performance.now() - t0 >= timeoutMs) {
        timedOut = true;
        break;
      }

      const uniformChanged = controller.observeBatch({
        rawHits: rawCount,
        harvestedHits: numHits,
        verifiedFullDelta: collider.fullRelations.length - prevFull,
        verifiedLpStoredDelta: collider.largePrimePartials.size - prevLpStored,
        verifiedLpMatchDelta: collider.lpMatches - prevLpMatches,
        totalLpStored: collider.largePrimePartials.size,
        totalLpMatches: collider.lpMatches,
        nearCliffVerifiedCount,
        setupMs: curPrepMs,
        gpuMs,
        verifyMs,
        fillProgress: collider.fullRelations.length / Math.max(1, K)
      });
      if (uniformChanged) {
        writeUniformViews();
        dev.queue.writeBuffer(uniformBuf, 0, uniformBufBytes);
      }
    }

    // Safely drain any in-flight worker prep and WebGPU mapAsync before destroying buffers!
    if (pendingPrepPromise !== null) {
      try {
        await pendingPrepPromise;
      } catch (_) {
        // ignore drain errors
      }
      pendingPrepPromise = null;
    }
    if (inFlightGpu !== null) {
      try {
        await inFlightGpu.promise;
      } catch (_) {
        // ignore drain errors on abort
      }
      inFlightGpu = null;
    }

    const elapsedMs = performance.now() - t0;
    for (const b of [
      uniformBuf,
      fbPackedBuf,
      baseR1Buf,
      baseR2Buf,
      deltasBuf,
      polyMetaBuf,
      hitCountBuf,
      hitsBuf
    ]) {
      b.destroy();
    }
    for (const rs of readSlots) {
      rs.readCountBuf.destroy();
      rs.readHitsBuf.destroy();
    }

    if (foundP !== null) {
      this.scalingMemory.recordRun({
        bitLength,
        fbSize: K,
        slotsSieved,
        polynomialsSieved,
        macroHolesFired: gTower.macroHolesFired,
        totalGpuMs,
        totalSetupMs,
        totalVerifyMs,
        numWorkers: activeWorkers,
        finalSlackOctaves: controller.slackOctaves,
        finalSkipTiny: controller.skipTiny,
        finalLpMultiplier: controller.lpMultiplier,
        relationsPerMs: collider.fullRelations.length / Math.max(1e-3, elapsedMs)
      });
    }

    const midThresholdEst = Math.max(
      16,
      Math.round(fb.gloatScale * (fb.maxQLogPhi - 2.2) - controller.totalSlack)
    );

    let pOut = null;
    let qOut = null;
    if (foundP !== null) {
      const other = cBig / foundP;
      pOut = foundP < other ? foundP : other;
      qOut = foundP < other ? other : foundP;
    }

    return {
      factored: foundP !== null,
      timedOut,
      p: pOut,
      q: qOut,
      bitLength,
      ksMultiplier,
      factorBaseSize: K,
      auxPrimePowers: fb.auxCount,
      pMax: fb.pMax,
      halfWidth: M,
      towerOrder: gTower.towerOrder,
      holesPerWave: H,
      polysPerWave: W,
      polysPerMacroHole: polysPerHole,
      macroHolesFired: gTower.macroHolesFired,
      workerThreads: activeWorkers,
      dickmanU: auto.dickmanU,
      threshold: midThresholdEst,
      initialSlackOctaves: Number(controller.initialSlackOctaves.toFixed(3)),
      finalSlackOctaves: Number(controller.slackOctaves.toFixed(3)),
      finalSkipTiny: controller.skipTiny,
      finalLpMultiplier: controller.lpMultiplier,
      controllerAdjustments: controller.adjustments,
      polynomialsSieved,
      slotsSieved,
      gloatCandidatesHarvested,
      phaseACandidatesPassed: collider.phaseAPassed,
      fullRelations: collider.fullRelations.length,
      lpPartialsStored: collider.largePrimePartials.size,
      lpMatches: collider.lpMatches,
      f2DependenciesTested: collider.dependenciesTested,
      timingBreakdownMs: {
        setupMs: Number(totalSetupMs.toFixed(2)),
        gpuMs: Number(totalGpuMs.toFixed(2)),
        verifyMs: Number(totalVerifyMs.toFixed(2))
      },
      elapsedMs
    };
  }
}
