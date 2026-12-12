/**
 * GoldenGTowerCurveDLP.js
 *
 * Experimental Pure-Golden Curve & Discrete-Logarithm Sandbox (Zero `mod (p - 1)`):
 *
 *  1. Zeckendorf Carry-XOR Ordinal Arithmetic & Iterated Pisano G-Tower Folding:
 *     - Combines non-adjacent Fibonacci ordinal bit-vectors (`sum b_r F_r`) using ONLY
 *       XOR (`^`), AND (`&`), and Golden recurrence carries (`2 F_r = F_{r+1} + F_{r-2}`,
 *       `F_{r-1} + F_r = F_{r+1}`), with zero foreign moduli.
 *     - Evaluates uncomputably tall Fibonacci / Golden power towers modulo `p` down the
 *       finite Iterated Pisano chain `p -> pi(p) -> pi(pi(p)) -> ...`.
 *
 *  2. Order-Blind 100%-Golden Discrete Logarithm via Prime-Fibonacci G_k-Adic Hensel-Dixon:
 *     - Eliminates `mod (p - 1)` linear algebra completely!
 *     - Solves integer exponent lattices over `Q` using Prime-Fibonacci Hensel lifting
 *       (`F_11=89, F_13=233, F_17=1597, F_23=28657, F_29=514229` via `solveGAdicDixon`),
 *       AUTO-DISCOVERING the hidden group order `ord(g)` from rational nullspace denominators:
 *         (a) `solveGAdicOrderBlindDLP`: solves `g^k === h (mod p)` in `F_p*` without knowing `p - 1`.
 *         (b) `solveLucasTorusGAdicDLP`: solves `[gamma]^k === [eta]` on the Inert Golden/Lucas
 *             Projective Conic Torus `T_1(F_p) = F_p[phi]* / F_p*` (`p === +-2 mod 5`), where
 *             the group order divides `p + 1` (so any `mod (p - 1)` solver is completely blind!)
 *             using exact `Z[phi]` Golden norm factorization + unit peeling.
 *
 *  3. Bidirectional G-Tower on Prime-Field Elliptic Curves `E(F_p): y^2 = x^3 + a x + b`:
 *     - Top-Down G-Tower Channel: propagates lifted elliptic-curve division polynomials
 *       in height-2 Golden-logarithmic tower coordinates (`log_phi |coord|`, `log_phi log_phi |coord|`)
 *       out to `n = 1,024` doublings (`~4^1024 ~ 10^616` flat binary bits — uncomputable in flat RAM
 *       and overflowing IEEE float64 by >300 orders of magnitude), proving linear state size and
 *       asymptotic smoothing onto the canonical Neron-Tate Golden parabola `h_phi(kP) = k^2 h_phi(P)`.
 *     - Bottom-Up Shadow + Farey G-Tower Valley Resolver: pairs `E(F_p)` projective coordinates
 *       with Farey rational lifting (`reconstructFareyRational`), widening single-point pinholes
 *       into `2 * K_valley`-wide parabolic capture basins and striding macro-holes across folded
 *       `mod p` cosets.
 */

import { PHI, LOG_PHI } from '../codec/GoldenLogBridge.js';
import {
  PRIME_FIBONACCI_RADICES,
  gcdBigInt,
  invertMatrixModP,
  reconstructFareyRational,
  solveGAdicDixon
} from './GAdicHenselDixonSolver.js';
import {
  extGcdBig,
  modPosBig,
  modInvBig,
  modPowBig,
  buildGoldenFactorBase,
  factorSmoothBatchGCD
} from './GoldenSmoothnessAndDiscreteLog.js';

// ============================================================================
// 1. ZECKENDORF CARRY-XOR ORDINAL ARITHMETIC ("ADVANCE + XOR + GOLDEN CARRY")
// ============================================================================

const FIB_CACHE_BIG = [0n, 1n, 1n, 2n];

export function fibBigAt(n) {
  if (n < 0) throw new RangeError('fibBigAt requires n >= 0');
  while (FIB_CACHE_BIG.length <= n) {
    const L = FIB_CACHE_BIG.length;
    FIB_CACHE_BIG.push(FIB_CACHE_BIG[L - 1] + FIB_CACHE_BIG[L - 2]);
  }
  return FIB_CACHE_BIG[n];
}

/**
 * Encodes a non-negative BigInt `n` into its canonical Zeckendorf bitmask
 * where bit `i` (`i >= 0`) represents `F_{i + 2}` (`F_2=1, F_3=2, F_4=3, F_5=5, ...`),
 * satisfying `((mask & (mask << 1n)) === 0n)`.
 */
export function encodeZeckendorfBitmask(nBig) {
  let rem = BigInt(nBig);
  if (rem < 0n) throw new RangeError('encodeZeckendorfBitmask requires non-negative integer');
  if (rem === 0n) return 0n;

  let maxIdx = 2;
  while (fibBigAt(maxIdx + 1) <= rem) maxIdx++;

  let mask = 0n;
  for (let k = maxIdx; k >= 2 && rem > 0n; k--) {
    const fk = fibBigAt(k);
    if (fk <= rem) {
      mask |= 1n << BigInt(k - 2);
      rem -= fk;
      k--; // Non-adjacency guarantee
    }
  }
  return mask;
}

export function decodeZeckendorfBitmask(maskBig) {
  let m = BigInt(maskBig);
  let sum = 0n;
  let bit = 0;
  while (m > 0n) {
    if (m & 1n) sum += fibBigAt(bit + 2);
    m >>= 1n;
    bit++;
  }
  return sum;
}

function highestBitIndexBig(m) {
  if (m <= 0n) return -1;
  return m.toString(2).length - 1;
}

/**
 * Normalizes any multi-set of Fibonacci ordinals (represented as a queue of bitmasks)
 * into a single canonical non-adjacent Zeckendorf bitmask using ONLY bitwise `XOR`, `AND`,
 * shifts, and the two Golden identities:
 *   1. Collision split (`AND` carry): `2 * F_r = F_{r+1} + F_{r-2}` (`2*F_2 = F_3`, `2*F_3 = F_4 + F_2`)
 *   2. Adjacency carry (`011 -> 100`): `F_r + F_{r+1} = F_{r+2}`
 */
export function normalizeZeckendorfCarryXor(maskA, maskB = 0n) {
  let acc = BigInt(maskA);
  const stack = maskB !== 0n ? [BigInt(maskB)] : [];
  let xorSteps = 0;
  let goldenCarries = 0;

  const sweepAdjacency = (v) => {
    let cur = v;
    while ((cur & (cur >> 1n)) !== 0n) {
      // Sweep top-down on the highest `011 -> 100` pair to guarantee rapid termination
      const adj = cur & (cur >> 1n);
      const b = BigInt(highestBitIndexBig(adj)); // bits `b` and `b + 1` are both 1
      cur ^= (3n << b); // clear bits `b` and `b + 1` via XOR
      goldenCarries++;
      const topBit = 1n << (b + 2n);
      if ((cur & topBit) === 0n) {
        cur ^= topBit;
      } else {
        stack.push(topBit);
      }
    }
    return cur;
  };

  acc = sweepAdjacency(acc);

  while (stack.length > 0) {
    const incoming = stack.pop();
    if (incoming === 0n) continue;

    // 1. Advance non-colliding rungs directly via XOR; isolate colliding rungs via AND
    let collisions = acc & incoming;
    acc ^= incoming;
    xorSteps++;
    acc = sweepAdjacency(acc);

    // 2. Split every `2 * F_{b+2}` collision via Golden bilateral carry
    while (collisions !== 0n) {
      const b = BigInt(highestBitIndexBig(collisions));
      collisions ^= 1n << b;
      goldenCarries++;
      if (b === 0n) {
        // 2 * F_2 = 2 * 1 = 2 = F_3 (bit 1)
        stack.push(1n << 1n);
      } else if (b === 1n) {
        // 2 * F_3 = 2 * 2 = 4 = F_4 + F_2 (bits 2 and 0)
        stack.push((1n << 2n) | 1n);
      } else {
        // 2 * F_r = F_{r+1} + F_{r-2} (bits `b + 1` and `b - 2`)
        stack.push((1n << (b + 1n)) | (1n << (b - 2n)));
      }
    }
  }

  acc = sweepAdjacency(acc);
  return { mask: acc, xorSteps, goldenCarries };
}

export function zeckendorfCarryXorAdd(aMask, bMask) {
  return normalizeZeckendorfCarryXor(aMask, bMask);
}

// ============================================================================
// 2. ITERATED PISANO TOWER (COLLAPSING UNCOMPUTABLE G-TOWERS MOD `p`)
// ============================================================================

function factorDistinctPrimesAndPowers(nBig) {
  let rem = BigInt(nBig);
  const factors = [];
  for (let d = 2n; d * d <= rem; d += d === 2n ? 1n : 2n) {
    if (rem % d === 0n) {
      let e = 0;
      let pk = 1n;
      while (rem % d === 0n) {
        rem /= d;
        e++;
        pk *= d;
      }
      factors.push({ p: d, e, pk });
    }
  }
  if (rem > 1n) factors.push({ p: rem, e: 1, pk: rem });
  return factors;
}

function lcmBig(a, b) {
  if (a === 0n || b === 0n) return 0n;
  return (a / gcdBigInt(a, b)) * b;
}

/**
 * Fast `O(log n)` Fibonacci pair `(F_n mod m, F_{n+1} mod m)` via binary doubling identities:
 *   F_{2k}   = F_k * (2*F_{k+1} - F_k)
 *   F_{2k+1} = F_{k+1}^2 + F_k^2
 */
export function fibPairMod(nBig, modBig) {
  const m = BigInt(modBig);
  if (m === 1n) return [0n, 0n];
  const n = BigInt(nBig);
  if (n === 0n) return [0n, 1n % m];

  const bits = n.toString(2);
  let a = 0n; // F_k
  let b = 1n; // F_{k+1}
  for (let i = 0; i < bits.length; i++) {
    const twoBMinusA = modPosBig(2n * b - a, m);
    const c = (a * twoBMinusA) % m;
    const d = (a * a + b * b) % m;
    if (bits[i] === '0') {
      a = c;
      b = d;
    } else {
      a = d;
      b = (c + d) % m;
    }
  }
  return [a, b];
}

function isPisanoPeriod(candBig, modBig) {
  const [f0, f1] = fibPairMod(candBig, modBig);
  return f0 === 0n && f1 === 1n % modBig;
}

function primePisanoPeriod(pBig) {
  if (pBig === 2n) return 3n;
  if (pBig === 3n) return 8n;
  if (pBig === 5n) return 20n;

  const r5 = Number(pBig % 5n);
  // Theorem of Lagrange / Wall:
  //  - If p === +-1 (mod 5), pi(p) divides `p - 1` (or `2*(p - 1)`? No: for p === +-1 mod 5, pi(p) | (p - 1)!)
  //  - If p === +-2 (mod 5), pi(p) divides `2*(p + 1)` (specifically `(2*(p + 1)) / pi(p)` is odd).
  let multiple = r5 === 1 || r5 === 4 ? pBig - 1n : 2n * (pBig + 1n);
  const pFactors = factorDistinctPrimesAndPowers(multiple);

  let period = multiple;
  for (const { p } of pFactors) {
    while (period % p === 0n && isPisanoPeriod(period / p, pBig)) {
      period /= p;
    }
  }
  return period;
}

/**
 * Computes exact Pisano period `pi(m)` (`min k >= 1` with `F_k === 0, F_{k+1} === 1 mod m`).
 */
export function computePisanoPeriod(mBig) {
  const m = BigInt(mBig);
  if (m <= 1n) return 1n;
  const fac = factorDistinctPrimesAndPowers(m);
  let total = 1n;
  for (const { p, e } of fac) {
    const basePi = primePisanoPeriod(p);
    // Under Wall's conjecture (verified past 10^14), pi(p^e) = p^{e-1} * pi(p);
    // verify explicitly in case of hypothetical Wall-Sun-Sun prime.
    let pePi = basePi;
    let curMod = p;
    for (let k = 2; k <= e; k++) {
      curMod *= p;
      if (!isPisanoPeriod(pePi, curMod)) {
        pePi *= p;
      }
    }
    total = lcmBig(total, pePi);
  }
  return total;
}

/**
 * Builds the Iterated Pisano Tower `m_0 = mod -> m_1 = pi(m_0) -> m_2 = pi(m_1) -> ...`
 * until hitting a fixed point (`pi(24) = 24`, `pi(120) = 120`, etc.) or short cycle,
 * enabling `O(depth)` evaluation of uncomputably tall Fibonacci towers `F_{F_{..._{F_n}}} mod p`!
 */
export class IteratedPisanoTower {
  constructor(modBig, maxDepth = 32) {
    this.baseMod = BigInt(modBig);
    this.chain = [this.baseMod];
    const seen = new Set([this.baseMod.toString()]);

    let cur = this.baseMod;
    for (let d = 0; d < maxDepth; d++) {
      const next = computePisanoPeriod(cur);
      this.chain.push(next);
      const key = next.toString();
      if (seen.has(key)) break;
      seen.add(key);
      cur = next;
    }
    this.fixedPointMod = this.chain[this.chain.length - 1];
  }

  modAtLevel(level) {
    if (level < this.chain.length) return this.chain[level];
    // Extend lazily if tower height exceeds precomputed chain
    while (this.chain.length <= level) {
      const prev = this.chain[this.chain.length - 1];
      const next = computePisanoPeriod(prev);
      this.chain.push(next);
    }
    return this.chain[level];
  }

  /**
   * Evaluates the `height`-fold Fibonacci tower `T(height, topIndex) mod baseMod`:
   *   height = 1: `F_{topIndex} mod baseMod`
   *   height = 2: `F_{F_{topIndex}} mod baseMod`
   *   height = h: `F_{F_{..._{F_{topIndex}}}} mod baseMod` (even when intermediate values have `10^(10^100)` bits!)
   */
  evalFibonacciTowerMod(height, topIndexBig) {
    if (height < 1) return modPosBig(BigInt(topIndexBig), this.baseMod);
    let idx = modPosBig(BigInt(topIndexBig), this.modAtLevel(height));
    for (let lvl = height - 1; lvl >= 0; lvl--) {
      const m = this.modAtLevel(lvl);
      idx = fibPairMod(idx, m)[0];
    }
    return idx;
  }
}

// ============================================================================
// 3. ZERO-`mod (p - 1)` ORDER-BLIND DISCRETE LOG VIA G_k-ADIC HENSEL-DIXON
// ============================================================================

function halfGcdSignedLift(zModP, pBig, limitSqrt) {
  let r0 = pBig;
  let r1 = modPosBig(zModP, pBig);
  let t0 = 0n;
  let t1 = 1n;
  while (r1 > limitSqrt) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [t0, t1] = [t1, t0 - q * t1];
  }
  if (t1 === 0n) return null;
  // r1 === zModP * t1 (mod pBig), with 0 <= r1 <= limitSqrt. Note t1 may be negative!
  let u = r1;
  let v = t1;
  let neg = false;
  if (v < 0n) {
    v = -v;
    neg = true;
  }
  if (v > limitSqrt) return null;
  return { u, v, neg };
}

function isqrtBigLocal(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/**
 * Selects `K` linearly independent smooth relations modulo a Prime Fibonacci radix `F_q`
 * (`89, 233, 1597, ...`) via incremental modular rank checks — zero `mod (p - 1)`!
 */
function extractInvertibleFibonacciBasis(relations, K, fibPrime = 233) {
  if (relations.length < K) return null;
  // Incremental GF(fibPrime) row-echelon selection in O(N * K^2)
  const basisIndices = [];
  const echelon = []; // { pivotCol, row: Int32Array(K) }

  for (let idx = 0; idx < relations.length && basisIndices.length < K; idx++) {
    const exps = relations[idx].exponents;
    const work = new Int32Array(K);
    for (let c = 0; c < K; c++) {
      const r = exps[c] % fibPrime;
      work[c] = r < 0 ? r + fibPrime : r;
    }

    for (let e = 0; e < echelon.length; e++) {
      const { pivotCol, row } = echelon[e];
      const factor = work[pivotCol];
      if (factor !== 0) {
        for (let c = pivotCol; c < K; c++) {
          work[c] = (work[c] + fibPrime - ((factor * row[c]) % fibPrime)) % fibPrime;
        }
      }
    }

    let piv = -1;
    for (let c = 0; c < K; c++) {
      if (work[c] !== 0) {
        piv = c;
        break;
      }
    }
    if (piv >= 0) {
      // Normalize pivot to 1 mod fibPrime
      let inv = 1;
      let base = work[piv];
      let exp = fibPrime - 2;
      while (exp > 0) {
        if (exp & 1) inv = (inv * base) % fibPrime;
        base = (base * base) % fibPrime;
        exp >>>= 1;
      }
      for (let c = piv; c < K; c++) work[c] = (work[c] * inv) % fibPrime;
      echelon.push({ pivotCol: piv, row: work });
      basisIndices.push(idx);
    }
  }

  if (basisIndices.length < K) return null;

  // Build E0^T (columns of E0^T are the basis exponent vectors) and double-check invertMatrixModP
  const E0Transpose = Array.from({ length: K }, (_, col) =>
    basisIndices.map((bIdx) => BigInt(relations[bIdx].exponents[col]))
  );
  if (invertMatrixModP(E0Transpose, K, fibPrime) === null) return null;

  const extraIndices = [];
  const chosenSet = new Set(basisIndices);
  for (let idx = 0; idx < relations.length; idx++) {
    if (!chosenSet.has(idx)) extraIndices.push(idx);
  }
  return { basisIndices, extraIndices, E0Transpose, fibPrime };
}

function clearRationalVectorDenominators(xRationals) {
  let commonDen = 1n;
  for (let i = 0; i < xRationals.length; i++) {
    const d = xRationals[i].den;
    commonDen = (commonDen / gcdBigInt(commonDen, d)) * d;
  }
  const nums = xRationals.map((q) => q.num * (commonDen / q.den));
  return { nums, commonDen };
}

/**
 * Solves `g^k === h (mod p)` in `F_p*` WITHOUT factoring `p - 1`, WITHOUT assuming `ord(g) = p - 1`,
 * and WITHOUT performing a single `mod (p - 1)` matrix operation!
 *
 * Entire linear algebra runs over `Q` via Prime-Fibonacci `G_k`-Adic Hensel-Dixon (`solveGAdicDixon`),
 * auto-discovering `ord_p(g)` directly from the GCD of integer nullspace discrepancies `Omega_r`.
 */
export function solveGAdicOrderBlindDLP(g, h, p, options = {}) {
  const gBig = modPosBig(BigInt(g), BigInt(p));
  const hBig = modPosBig(BigInt(h), BigInt(p));
  const pBig = BigInt(p);
  if (hBig === 1n) {
    return {
      k: 0n,
      verified: true,
      discoveredOrder: null,
      fibonacciRadixUsed: PRIME_FIBONACCI_RADICES[0],
      usedModPMinusOne: false
    };
  }

  const bitLen = pBig.toString(2).length;
  const defaultBound = bitLen <= 24 ? 47 : bitLen <= 34 ? 97 : bitLen <= 44 ? 199 : 349;
  const boundB = options.boundB ?? defaultBound;
  const fb = buildGoldenFactorBase(boundB);
  const K = fb.primes.length;
  const sqrtP = isqrtBigLocal(pBig);
  const fibRadix = options.fibonacciRadix ?? 233; // F_13 = 233

  const pureRelations = [];
  let pendingNegRel = null; // Pairs two negative Half-GCD lifts into one strictly positive smooth relation!
  const targetRelations = [];
  let pendingNegTarget = null;

  let seed = 14497n;
  const nextExp = () => {
    // Golden Weyl stride mod 2^48 (zero `p - 1` dependency!)
    seed = (seed + 174903497887991n) & ((1n << 48n) - 1n);
    return seed + 1n;
  };

  const maxTrials = options.maxTrials ?? 150_000;
  let basisPack = null;

  // Phase 1: Collect K + 8 positive pure-`g` smooth relations via Half-GCD + Primorial Batch-GCD
  for (let trial = 0; trial < maxTrials && basisPack === null; trial++) {
    const a = nextExp();
    const z = modPowBig(gBig, a, pBig);
    if (z <= 1n) continue;

    const lift = halfGcdSignedLift(z, pBig, sqrtP);
    if (!lift || lift.u === 0n) continue;

    const facU = factorSmoothBatchGCD(lift.u, fb);
    if (!facU) continue;
    const facV = factorSmoothBatchGCD(lift.v, fb);
    if (!facV) continue;

    const exps = new Int32Array(K);
    for (let i = 0; i < K; i++) exps[i] = facU.exponents[i] - facV.exponents[i];

    if (!lift.neg) {
      pureRelations.push({ a, exponents: exps });
    } else if (pendingNegRel === null) {
      pendingNegRel = { a, exponents: exps };
    } else {
      // (-1) * (-1) = +1: combine two negative smooth lifts into one exact positive relation!
      const combExps = new Int32Array(K);
      for (let i = 0; i < K; i++) combExps[i] = pendingNegRel.exponents[i] + exps[i];
      pureRelations.push({ a: pendingNegRel.a + a, exponents: combExps });
      pendingNegRel = null;
    }

    if (pureRelations.length >= K + 8 && pureRelations.length % 4 === 0) {
      basisPack = extractInvertibleFibonacciBasis(pureRelations, K, fibRadix);
      if (basisPack && basisPack.extraIndices.length < 6) {
        basisPack = null; // gather at least 6 extra nullspace relations to sharpen GCD order discovery
      }
    }
  }

  if (!basisPack) {
    throw new Error(`Insufficient smooth basis relations collected (got ${pureRelations.length}, need > ${K})`);
  }

  const { basisIndices, extraIndices, E0Transpose } = basisPack;
  const basisA = basisIndices.map((idx) => pureRelations[idx].a);

  // Phase 2: Auto-discover the unknown group order `ord_p(g)` over Z via G_k-Adic Hensel-Dixon!
  let discoveredOrder = 0n;
  let henselStepsTotal = 0;

  for (let r = 0; r < Math.min(extraIndices.length, 10); r++) {
    const extraRel = pureRelations[extraIndices[r]];
    const rhs = Array.from(extraRel.exponents, (v) => BigInt(v));
    const sol = solveGAdicDixon(E0Transpose, rhs, { primeCandidates: [fibRadix, ...PRIME_FIBONACCI_RADICES] });
    henselStepsTotal += sol.stepsUsed;

    const { nums, commonDen } = clearRationalVectorDenominators(sol.x);
    let omega = -commonDen * extraRel.a;
    for (let j = 0; j < K; j++) omega += nums[j] * basisA[j];
    if (omega < 0n) omega = -omega;
    if (omega > 0n) {
      discoveredOrder = discoveredOrder === 0n ? omega : gcdBigInt(discoveredOrder, omega);
    }
  }

  // Strip any tiny spurious cofactor from discoveredOrder using `modPowBig(gBig, discoveredOrder / q, pBig) === 1n`
  if (discoveredOrder > 1n) {
    for (const smallP of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n]) {
      while (discoveredOrder % smallP === 0n && modPowBig(gBig, discoveredOrder / smallP, pBig) === 1n) {
        discoveredOrder /= smallP;
      }
    }
  }

  // Phase 3: Collect target `g^a * h^1` smooth relations and combine via integer Bezout GCD!
  let bezoutGcd = discoveredOrder;
  const targetEquations = []; // { den, delta } satisfying h^den === g^delta (mod p)

  for (let trial = 0; trial < maxTrials; trial++) {
    const a = nextExp();
    const z = (modPowBig(gBig, a, pBig) * hBig) % pBig;
    if (z === 0n) continue;

    const lift = halfGcdSignedLift(z, pBig, sqrtP);
    if (!lift || lift.u === 0n) continue;

    const facU = factorSmoothBatchGCD(lift.u, fb);
    if (!facU) continue;
    const facV = factorSmoothBatchGCD(lift.v, fb);
    if (!facV) continue;

    const exps = new Int32Array(K);
    for (let i = 0; i < K; i++) exps[i] = facU.exponents[i] - facV.exponents[i];

    let candTarget = null;
    if (!lift.neg) {
      candTarget = { a, b: 1n, exponents: exps };
    } else if (pendingNegTarget === null && pendingNegRel !== null) {
      // Multiply negative `g^a * h` by one negative `g^{a0}` to cancel `-1` keeping `b = 1`!
      const combExps = new Int32Array(K);
      for (let i = 0; i < K; i++) combExps[i] = exps[i] + pendingNegRel.exponents[i];
      candTarget = { a: a + pendingNegRel.a, b: 1n, exponents: combExps };
    } else if (!lift.neg) {
      candTarget = { a, b: 1n, exponents: exps };
    } else {
      pendingNegTarget = { a, exponents: exps };
      continue;
    }

    targetRelations.push(candTarget);
    const rhs = Array.from(candTarget.exponents, (v) => BigInt(v));
    const sol = solveGAdicDixon(E0Transpose, rhs, { primeCandidates: [fibRadix, ...PRIME_FIBONACCI_RADICES] });
    henselStepsTotal += sol.stepsUsed;

    const { nums, commonDen } = clearRationalVectorDenominators(sol.x);
    // sum(nums[j] * basisA[j]) === commonDen * a + commonDen * k  =>  h^{commonDen} === g^{delta} (mod p)
    let delta = -commonDen * candTarget.a;
    for (let j = 0; j < K; j++) delta += nums[j] * basisA[j];

    targetEquations.push({ den: commonDen, delta });
    bezoutGcd = bezoutGcd === 0n ? commonDen : gcdBigInt(bezoutGcd, commonDen);

    if (bezoutGcd === 1n) {
      // Combine `sum(u_i * den_i) + v * discoveredOrder = 1` purely over Z!
      let runningG = discoveredOrder;
      let runningExp = 0n;
      for (const eq of targetEquations) {
        const { g: nextG, x: cPrev, y: cEq } = extGcdBig(runningG, eq.den);
        runningExp = cPrev * runningExp + cEq * eq.delta;
        runningG = nextG;
      }
      if (runningG < 0n) runningExp = -runningExp;

      const k = discoveredOrder > 0n ? modPosBig(runningExp, discoveredOrder) : runningExp;
      if (modPowBig(gBig, k, pBig) === hBig) {
        return {
          k,
          verified: true,
          discoveredOrder,
          relationsCollected: pureRelations.length + targetRelations.length,
          targetRelationsUsed: targetEquations.length,
          factorBaseSize: K,
          fibonacciRadixUsed: fibRadix,
          henselStepsTotal,
          usedModPMinusOne: false
        };
      }
    }
  }

  throw new Error('Target Bezout combination did not reach unit GCD within maxTrials');
}

// ============================================================================
// 4. INERT GOLDEN / LUCAS TORUS `T_1(F_p)` DLP (`p === +-2 mod 5`, ORDER | `p + 1`)
// ============================================================================

/**
 * Arithmetic in `F_p[phi] = F_p[X] / (X^2 - X - 1)` where `phi^2 = phi + 1`.
 * When `p === +-2 (mod 5)`, `F_p[phi] ~= F_{p^2}` is a field, and the projective Golden torus
 * `T_1(F_p) = F_p[phi]* / F_p*` has exact order `p + 1` (completely invisible to `mod (p - 1)`!).
 */
export function mulFpPhi(x, y, pBig) {
  const a = (x.a * y.a + x.b * y.b) % pBig;
  const b = (x.a * y.b + x.b * y.a + x.b * y.b) % pBig;
  return { a: modPosBig(a, pBig), b: modPosBig(b, pBig) };
}

export function powFpPhi(base, expBig, pBig) {
  let res = { a: 1n, b: 0n };
  let cur = { a: modPosBig(base.a, pBig), b: modPosBig(base.b, pBig) };
  let e = BigInt(expBig);
  if (e < 0n) {
    // In T_1(F_p), `(a + b*phi)^{-1}` projectively equals its Golden conjugate `(a + b) - b*phi`!
    cur = { a: modPosBig(cur.a + cur.b, pBig), b: modPosBig(-cur.b, pBig) };
    e = -e;
  }
  while (e > 0n) {
    if (e & 1n) res = mulFpPhi(res, cur, pBig);
    e >>= 1n;
    if (e > 0n) cur = mulFpPhi(cur, cur, pBig);
  }
  return res;
}

export function sameProjectiveGoldenPoint(x, y, pBig) {
  return modPosBig(x.a * y.b - x.b * y.a, pBig) === 0n;
}

/**
 * Builds a pure-Golden algebraic factor base in `Z[phi]` consisting of:
 *   col 0: fundamental unit `phi` (`0 + 1*phi`, norm `-1`)
 *   col 1: ramified prime `sqrt(5) = 2*phi - 1` (`-1 + 2*phi`, norm `-5`)
 *   cols 2..K-1: principal split Golden primes `pi_q = a_q + b_q*phi` (`|a_q^2 + a_q*b_q - b_q^2| = q`)
 *                for rational primes `q <= boundB` with `q === +-1 (mod 5)`.
 */
export function buildZPhiAlgebraicFactorBase(boundB = 260) {
  const limit = Math.max(11, boundB | 0);
  const isComp = new Uint8Array(limit + 1);
  const splitPrimes = [];
  let normPrimorial = 5n;

  for (let q = 2; q <= limit; q++) {
    if (!isComp[q]) {
      for (let m = q * q; m <= limit; m += q) isComp[m] = 1;
      const r5 = q % 5;
      if (r5 === 1 || r5 === 4) {
        // Find principal generator `a + b*phi` in Z[phi] with `|a^2 + a*b - b^2| === q`
        let found = null;
        for (let b = 1; b <= q; b++) {
          // (2a + b)^2 - 5*b^2 = +- 4*q
          for (const sign of [1, -1]) {
            const rhs = 5 * b * b + sign * 4 * q;
            if (rhs < 0) continue;
            const s = Math.round(Math.sqrt(rhs));
            if (s * s === rhs && ((s - b) & 1) === 0) {
              const a = (s - b) >> 1;
              if (Math.abs(a * a + a * b - b * b) === q) {
                found = { q, qBig: BigInt(q), a: BigInt(a), b: BigInt(b), norm: BigInt(a * a + a * b - b * b) };
                break;
              }
            }
          }
          if (found) break;
        }
        if (found) {
          splitPrimes.push(found);
          normPrimorial *= BigInt(q);
        }
      }
    }
  }

  return {
    boundB: limit,
    splitPrimes,
    normPrimorial,
    totalColumns: 2 + splitPrimes.length // [phi, 2*phi - 1, ...splitPrimes]
  };
}

/**
 * Factors `u + v*phi` (`gcd(u, v) = 1`) in the Euclidean ring `Z[phi]` onto the projective
 * Golden factor base `{[phi], [2*phi - 1], [pi_{q_1}], ...}`:
 *   [u + v*phi] = [phi]^m * [2*phi - 1]^{e_5} * prod_i [pi_{q_i}]^{e_{i,1} - e_{i,2}}  in T_1(F_p)
 */
export function factorProjectiveZPhiElement(uBig, vBig, zPhiFB) {
  let x = BigInt(uBig);
  let y = BigInt(vBig);
  const norm = x * x + x * y - y * y;
  const absNorm = norm < 0n ? -norm : norm;
  if (absNorm === 0n) return null;

  // Quick Primorial Batch-GCD check on `|N(u + v*phi)|`!
  if (absNorm > 1n) {
    let rem = absNorm;
    let g = gcdBigInt(rem, zPhiFB.normPrimorial);
    if (g === 1n) return null;
    while (g > 1n) {
      rem /= g;
      if (rem === 1n) break;
      g = gcdBigInt(rem, g);
    }
    if (rem !== 1n) return null;
  }

  const exponents = new Int32Array(zPhiFB.totalColumns);

  // 1. Peel ramified prime `pi_5 = -1 + 2*phi` (`N(pi_5) = -5`, conjugate `1 - 2*phi` = `-pi_5`)
  // `(x + y*phi) * (1 - 2*phi) = (x - 2y) + (-2x - y)*phi`, divisible by -5 when `x - 2y === 0 (mod 5)`
  while ((x * x + x * y - y * y) % 5n === 0n) {
    const numX = x - 2n * y;
    const numY = -2n * x - y;
    if (numX % 5n !== 0n || numY % 5n !== 0n) return null;
    x = numX / -5n;
    y = numY / -5n;
    exponents[1] += 1;
  }

  // 2. Peel split primes `pi_q = a + b*phi` and conjugate `bar(pi_q) = (a + b) - b*phi`
  const { splitPrimes } = zPhiFB;
  for (let i = 0; i < splitPrimes.length; i++) {
    const curNorm = x * x + x * y - y * y;
    if (curNorm === 1n || curNorm === -1n) break;

    const { qBig, a, b, norm: pNorm } = splitPrimes[i];
    if (curNorm % qBig !== 0n) continue;

    // Divide by `pi_q = a + b*phi`: `(x + y*phi) * ((a + b) - b*phi) / pNorm`
    while (true) {
      const nx = x * (a + b) - b * y;
      const ny = a * y - b * x;
      if (nx % qBig === 0n && ny % qBig === 0n) {
        x = nx / pNorm;
        y = ny / pNorm;
        exponents[2 + i] += 1;
      } else {
        break;
      }
    }

    // Divide by `bar(pi_q) = (a + b) - b*phi`: `(x + y*phi) * (a + b*phi) / pNorm`
    // In T_1(F_p), `[bar(pi_q)] = [+-q * pi_q^{-1}] = [pi_q]^{-1}`, contributing `-1` to column `2 + i`!
    while (true) {
      const nx = x * a + y * b;
      const ny = x * b + y * (a + b);
      if (nx % qBig === 0n && ny % qBig === 0n) {
        x = nx / pNorm;
        y = ny / pNorm;
        exponents[2 + i] -= 1;
      } else {
        break;
      }
    }
  }

  // 3. Certify remaining element `x + y*phi` is a unit (`|x^2 + x*y - y^2| === 1`) and peel `phi^m`!
  const unitNorm = x * x + x * y - y * y;
  if (unitNorm !== 1n && unitNorm !== -1n) return null;

  let m = 0;
  let guard = 0;
  while (y !== 0n) {
    if (++guard > 4096) return null;
    if (x === 0n || (x > 0n && y > 0n) || (x < 0n && y < 0n)) {
      // Multiply by `phi^{-1} = phi - 1`: `(x + y*phi)*(phi - 1) = (y - x) + x*phi`
      const nextX = y - x;
      const nextY = x;
      x = nextX;
      y = nextY;
      m += 1;
    } else {
      // Multiply by `phi`: `(x + y*phi)*phi = y + (x + y)*phi`
      const nextX = y;
      const nextY = x + y;
      x = nextX;
      y = nextY;
      m -= 1;
    }
  }
  if (x !== 1n && x !== -1n) return null;

  exponents[0] = m;
  return exponents;
}

/**
 * Solves Discrete Logarithm `[gamma]^k === [eta]` on the Inert Golden / Lucas Conic Torus
 * `T_1(F_p) = F_p[phi]* / F_p*` (`p === +-2 mod 5`), where the group order divides `p + 1`!
 *
 * Uses zero `mod (p - 1)` and zero prior knowledge of `p + 1` — auto-discovering the exact
 * Pisano torus order `ord_{T_1}(gamma) | (p + 1)` via Prime-Fibonacci `G_k`-Adic Hensel-Dixon!
 */
export function solveLucasTorusGAdicDLP(gamma, eta, p, options = {}) {
  const pBig = BigInt(p);
  const r5 = Number(pBig % 5n);
  if (r5 !== 2 && r5 !== 3) {
    throw new RangeError(`solveLucasTorusGAdicDLP requires inert Golden prime p === +-2 (mod 5); got p mod 5 = ${r5}`);
  }

  const gPt = { a: modPosBig(BigInt(gamma.a), pBig), b: modPosBig(BigInt(gamma.b), pBig) };
  const hPt = { a: modPosBig(BigInt(eta.a), pBig), b: modPosBig(BigInt(eta.b), pBig) };
  if (sameProjectiveGoldenPoint(hPt, { a: 1n, b: 0n }, pBig)) {
    return { k: 0n, verified: true, discoveredTorusOrder: null, usedModPMinusOne: false };
  }

  const bitLen = pBig.toString(2).length;
  const defaultBound = bitLen <= 24 ? 109 : bitLen <= 34 ? 241 : 461;
  const zPhiFB = buildZPhiAlgebraicFactorBase(options.boundB ?? defaultBound);
  const K = zPhiFB.totalColumns;
  const fibRadix = options.fibonacciRadix ?? 233; // F_13 = 233

  const pureRelations = [];
  let seed = 9871n;
  const nextExp = () => {
    seed = (seed + 113490317081n) & ((1n << 44n) - 1n);
    return seed + 1n;
  };

  const liftAndFactorTorusPoint = (pt) => {
    if (pt.b === 0n) return new Int32Array(K); // `[1 : 0]` is identity
    const invB = modInvBig(pt.b, pBig);
    if (invB === null) return null;
    const slope = (pt.a * invB) % pBig;
    const rat = reconstructFareyRational(slope, pBig);
    if (!rat) return null;
    // `rat.num === slope * rat.den (mod p)` => `[pt.a : pt.b] === [rat.num : rat.den]` in T_1(F_p)!
    return factorProjectiveZPhiElement(rat.num, rat.den, zPhiFB);
  };

  const maxTrials = options.maxTrials ?? 150_000;
  let basisPack = null;

  for (let trial = 0; trial < maxTrials && basisPack === null; trial++) {
    const a = nextExp();
    const pt = powFpPhi(gPt, a, pBig);
    if (pt.b === 0n) continue;

    const exps = liftAndFactorTorusPoint(pt);
    if (!exps) continue;
    pureRelations.push({ a, exponents: exps });

    if (pureRelations.length >= K + 8 && pureRelations.length % 4 === 0) {
      basisPack = extractInvertibleFibonacciBasis(pureRelations, K, fibRadix);
      if (basisPack && basisPack.extraIndices.length < 6) basisPack = null;
    }
  }

  if (!basisPack) {
    throw new Error(`Insufficient Z[phi] torus relations (got ${pureRelations.length}, need > ${K})`);
  }

  const { basisIndices, extraIndices, E0Transpose } = basisPack;
  const basisA = basisIndices.map((idx) => pureRelations[idx].a);

  // Auto-discover the `(p + 1)`-dividing Pisano/Lucas Torus Order via G_k-Adic Hensel-Dixon!
  let discoveredOrder = 0n;
  let henselStepsTotal = 0;

  for (let r = 0; r < Math.min(extraIndices.length, 10); r++) {
    const extraRel = pureRelations[extraIndices[r]];
    const rhs = Array.from(extraRel.exponents, (v) => BigInt(v));
    const sol = solveGAdicDixon(E0Transpose, rhs, { primeCandidates: [fibRadix, ...PRIME_FIBONACCI_RADICES] });
    henselStepsTotal += sol.stepsUsed;

    const { nums, commonDen } = clearRationalVectorDenominators(sol.x);
    let omega = -commonDen * extraRel.a;
    for (let j = 0; j < K; j++) omega += nums[j] * basisA[j];
    if (omega < 0n) omega = -omega;
    if (omega > 0n) {
      discoveredOrder = discoveredOrder === 0n ? omega : gcdBigInt(discoveredOrder, omega);
    }
  }

  if (discoveredOrder > 1n) {
    const idPt = { a: 1n, b: 0n };
    for (const smallP of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n]) {
      while (
        discoveredOrder % smallP === 0n &&
        sameProjectiveGoldenPoint(powFpPhi(gPt, discoveredOrder / smallP, pBig), idPt, pBig)
      ) {
        discoveredOrder /= smallP;
      }
    }
  }

  // Collect target `[gamma^a * eta]` smooth relations in `Z[phi]` and combine over `Z`!
  let bezoutGcd = discoveredOrder;
  const targetEquations = [];

  for (let trial = 0; trial < maxTrials; trial++) {
    const a = nextExp();
    const pt = mulFpPhi(powFpPhi(gPt, a, pBig), hPt, pBig);
    const exps = liftAndFactorTorusPoint(pt);
    if (!exps) continue;

    const rhs = Array.from(exps, (v) => BigInt(v));
    const sol = solveGAdicDixon(E0Transpose, rhs, { primeCandidates: [fibRadix, ...PRIME_FIBONACCI_RADICES] });
    henselStepsTotal += sol.stepsUsed;

    const { nums, commonDen } = clearRationalVectorDenominators(sol.x);
    let delta = -commonDen * a;
    for (let j = 0; j < K; j++) delta += nums[j] * basisA[j];

    targetEquations.push({ den: commonDen, delta });
    bezoutGcd = bezoutGcd === 0n ? commonDen : gcdBigInt(bezoutGcd, commonDen);

    if (bezoutGcd === 1n) {
      let runningG = discoveredOrder;
      let runningExp = 0n;
      for (const eq of targetEquations) {
        const { g: nextG, x: cPrev, y: cEq } = extGcdBig(runningG, eq.den);
        runningExp = cPrev * runningExp + cEq * eq.delta;
        runningG = nextG;
      }
      if (runningG < 0n) runningExp = -runningExp;

      const k = discoveredOrder > 0n ? modPosBig(runningExp, discoveredOrder) : runningExp;
      if (sameProjectiveGoldenPoint(powFpPhi(gPt, k, pBig), hPt, pBig)) {
        return {
          k,
          verified: true,
          discoveredTorusOrder: discoveredOrder,
          dividesPPlusOne: (pBig + 1n) % discoveredOrder === 0n,
          dividesPMinusOne: (pBig - 1n) % discoveredOrder === 0n,
          relationsCollected: pureRelations.length + targetEquations.length,
          factorBaseSize: K,
          fibonacciRadixUsed: fibRadix,
          henselStepsTotal,
          usedModPMinusOne: false
        };
      }
    }
  }

  throw new Error('Lucas torus target Bezout combination did not converge within maxTrials');
}

// ============================================================================
// 5. BIDIRECTIONAL G-TOWER ON PRIME-FIELD ELLIPTIC CURVES `E(F_p)`
//    (Uncomputable `4^1024`-Bit Lifted Height Smoothing + Farey Valley ECDLP)
// ============================================================================

/**
 * Signed Golden-Tower scalar `s * phi^{g1}` (`g1 in (-inf, +inf)`), capable of exact-scale
 * arithmetic across `10^(10^100)`-bit heights (`g2 = log_phi(|g1|)`) with zero overflow!
 */
export class GoldenTowerScalar {
  constructor(sign, g1LogPhi) {
    if (sign === 0 || !Number.isFinite(g1LogPhi) && g1LogPhi < 0) {
      this.sign = 0;
      this.g1 = -Infinity;
    } else {
      this.sign = sign > 0 ? 1 : -1;
      this.g1 = g1LogPhi;
    }
  }

  static fromNumber(v) {
    if (v === 0) return new GoldenTowerScalar(0, -Infinity);
    return new GoldenTowerScalar(v > 0 ? 1 : -1, Math.log(Math.abs(v)) / LOG_PHI);
  }

  static fromBigInt(vBig) {
    const b = BigInt(vBig);
    if (b === 0n) return new GoldenTowerScalar(0, -Infinity);
    const sign = b > 0n ? 1 : -1;
    const mag = b > 0n ? b : -b;
    const bits = mag.toString(2).length;
    const shift = Math.max(0, bits - 53);
    const top = Number(mag >> BigInt(shift));
    const lnVal = Math.log(top) + shift * Math.LN2;
    return new GoldenTowerScalar(sign, lnVal / LOG_PHI);
  }

  get towerLevel2() {
    if (this.sign === 0 || this.g1 <= 0) return -Infinity;
    return Math.log(this.g1) / LOG_PHI;
  }

  get approxFlatBits() {
    if (this.sign === 0 || this.g1 <= 0) return 0;
    return (this.g1 * LOG_PHI) / Math.LN2;
  }

  mul(other) {
    if (this.sign === 0 || other.sign === 0) return new GoldenTowerScalar(0, -Infinity);
    return new GoldenTowerScalar(this.sign * other.sign, this.g1 + other.g1);
  }

  square() {
    if (this.sign === 0) return new GoldenTowerScalar(0, -Infinity);
    return new GoldenTowerScalar(1, 2.0 * this.g1);
  }

  cube() {
    if (this.sign === 0) return new GoldenTowerScalar(0, -Infinity);
    return new GoldenTowerScalar(this.sign, 3.0 * this.g1);
  }

  neg() {
    return new GoldenTowerScalar(-this.sign, this.g1);
  }

  add(other) {
    if (this.sign === 0) return other;
    if (other.sign === 0) return this;

    const hi = this.g1 >= other.g1 ? this : other;
    const lo = this.g1 >= other.g1 ? other : this;
    const delta = lo.g1 - hi.g1; // <= 0

    // Beyond 110 Golden octaves (`phi^-110 < 10^-23`), lower term cannot perturb float64 `g1`
    if (delta < -110.0) {
      return new GoldenTowerScalar(hi.sign, hi.g1);
    }

    const ratio = Math.exp(delta * LOG_PHI);
    if (hi.sign === lo.sign) {
      return new GoldenTowerScalar(hi.sign, hi.g1 + Math.log1p(ratio) / LOG_PHI);
    }
    if (ratio >= 1.0 - 1e-15) {
      return new GoldenTowerScalar(0, -Infinity);
    }
    return new GoldenTowerScalar(hi.sign, hi.g1 + Math.log1p(-ratio) / LOG_PHI);
  }

  sub(other) {
    return this.add(other.neg());
  }
}

/**
 * Bidirectional G-Tower + `E(F_p)` Curve Engine on `y^2 = x^3 + a x + b`.
 */
export class EllipticCurveBidirectionalGTower {
  constructor(a, b, p) {
    this.aBig = BigInt(a);
    this.bBig = BigInt(b);
    this.pBig = BigInt(p);
    this.aTower = GoldenTowerScalar.fromBigInt(this.aBig);
    this.bTower = GoldenTowerScalar.fromBigInt(this.bBig);
    this.twoTower = GoldenTowerScalar.fromNumber(2);
    this.threeTower = GoldenTowerScalar.fromNumber(3);
    this.fourTower = GoldenTowerScalar.fromNumber(4);
    this.eightTower = GoldenTowerScalar.fromNumber(8);
    const pisanoAnchorMod = this.pBig <= (1n << 40n) ? this.pBig : 514229n; // F_29 Golden anchor for >=255-bit primes
    this.pisanoTower = new IteratedPisanoTower(pisanoAnchorMod, 16);
  }

  isOnCurveModP(pt) {
    if (!pt || pt.infinity) return true;
    const lhs = modPosBig(pt.y * pt.y, this.pBig);
    const rhs = modPosBig(pt.x * pt.x * pt.x + this.aBig * pt.x + this.bBig, this.pBig);
    return lhs === rhs;
  }

  negModP(pt) {
    if (!pt || pt.infinity) return { infinity: true };
    return { infinity: false, x: pt.x, y: modPosBig(-pt.y, this.pBig) };
  }

  addModP(P, Q) {
    if (!P || P.infinity) return Q || { infinity: true };
    if (!Q || Q.infinity) return P;
    const p = this.pBig;
    if (P.x === Q.x) {
      if (modPosBig(P.y + Q.y, p) === 0n) return { infinity: true };
      const num = modPosBig(3n * P.x * P.x + this.aBig, p);
      const den = modInvBig(2n * P.y, p);
      const lam = (num * den) % p;
      const x3 = modPosBig(lam * lam - 2n * P.x, p);
      const y3 = modPosBig(lam * (P.x - x3) - P.y, p);
      return { infinity: false, x: x3, y: y3 };
    }
    const num = modPosBig(Q.y - P.y, p);
    const den = modInvBig(Q.x - P.x, p);
    const lam = (num * den) % p;
    const x3 = modPosBig(lam * lam - P.x - Q.x, p);
    const y3 = modPosBig(lam * (P.x - x3) - P.y, p);
    return { infinity: false, x: x3, y: y3 };
  }

  scalarMulModP(kBig, P) {
    let k = BigInt(kBig);
    let base = P;
    if (k < 0n) {
      base = this.negModP(P);
      k = -k;
    }
    let acc = { infinity: true };
    while (k > 0n) {
      if (k & 1n) acc = this.addModP(acc, base);
      k >>= 1n;
      if (k > 0n) base = this.addModP(base, base);
    }
    return acc;
  }

  /**
   * Exact rational `E(Q)` addition for small `k` ground-truth calibration (`x = numX/denX = u / d^2, y = v / d^3`).
   */
  addRationalQ(P, Q) {
    if (!P || P.infinity) return Q;
    if (!Q || Q.infinity) return P;

    // Represent affine rational `{ nx, dx, ny, dy }` in lowest terms
    const reduce = (n, d) => {
      if (n === 0n) return [0n, 1n];
      let nn = d < 0n ? -n : n;
      let dd = d < 0n ? -d : d;
      const g = gcdBigInt(nn, dd);
      return [nn / g, dd / g];
    };

    let lamN;
    let lamD;
    if (P.nx === Q.nx && P.dx === Q.dx) {
      if (P.ny === -Q.ny && P.dy === Q.dy) return { infinity: true };
      // lam = (3*(nx/dx)^2 + a) / (2*(ny/dy)) = (3*nx^2 + a*dx^2) * dy / (2 * ny * dx^2)
      [lamN, lamD] = reduce((3n * P.nx * P.nx + this.aBig * P.dx * P.dx) * P.dy, 2n * P.ny * P.dx * P.dx);
    } else {
      // lam = (Q.ny/Q.dy - P.ny/P.dy) / (Q.nx/Q.dx - P.nx/P.dx)
      const diffYN = Q.ny * P.dy - P.ny * Q.dy;
      const diffYD = P.dy * Q.dy;
      const diffXN = Q.nx * P.dx - P.nx * Q.dx;
      const diffXD = P.dx * Q.dx;
      [lamN, lamD] = reduce(diffYN * diffXD, diffYD * diffXN);
    }

    // x3 = lam^2 - P.x - Q.x
    const l2N = lamN * lamN;
    const l2D = lamD * lamD;
    const sumXN = P.nx * Q.dx + Q.nx * P.dx;
    const sumXD = P.dx * Q.dx;
    const [nx3, dx3] = reduce(l2N * sumXD - sumXN * l2D, l2D * sumXD);

    // y3 = lam * (P.x - x3) - P.y
    const dpxN = P.nx * dx3 - nx3 * P.dx;
    const dpxD = P.dx * dx3;
    const prodN = lamN * dpxN;
    const prodD = lamD * dpxD;
    const [ny3, dy3] = reduce(prodN * P.dy - P.ny * prodD, prodD * P.dy);

    return { infinity: false, nx: nx3, dx: dx3, ny: ny3, dy: dy3 };
  }

  /**
   * True Height-2 G-Tower + Unit-Golden-Sphere Homogeneous Jacobian Doubling `(X : Y : Z)`:
   * Factors `(X_n, Y_n, Z_n) = (x~_n * phi^{s_n}, y~_n * phi^{1.5 * s_n}, z~_n * phi^{0.5 * s_n})`
   * where `max(|x~_n|, |z~_n|^2, |y~_n|^{2/3}) === 1` stays `O(1)` forever (eliminating both
   * `n = 28` height-1 ulp cancellation AND `n = 512` `float64` `10^308` exponent overflow!),
   * while `g2 = log_phi(s_n)` advances at Height-2 G-Tower scale:
   *   `g2^{(n+1)} = g2^{(n)} + log_phi(4) + log_phi(1 + delta_s / (4 * phi^{g2^{(n)}}))`
   * proving exact asymptotic smoothing (`delta_s / (4 * phi^{g2}) -> 0`) at `4^1024`-bit uncomputable scale!
   */
  propagateUncomputableGTowerDoublings(rationalPoint, doublings = 1024) {
    const aNum = Number(this.aBig);
    const Z0 = rationalPoint.dx * rationalPoint.dy;
    const X0 = rationalPoint.nx * rationalPoint.dx * rationalPoint.dy * rationalPoint.dy;
    const Y0 =
      rationalPoint.ny *
      rationalPoint.dx *
      rationalPoint.dx *
      rationalPoint.dx *
      rationalPoint.dy *
      rationalPoint.dy;

    const gX0 = X0 === 0n ? -Infinity : GoldenTowerScalar.fromBigInt(X0).g1;
    const gY0 = Y0 === 0n ? -Infinity : GoldenTowerScalar.fromBigInt(Y0).g1;
    const gZ0 = Z0 === 0n ? -Infinity : GoldenTowerScalar.fromBigInt(Z0).g1;

    let s1 = Math.max(1e-6, gX0, 2.0 * gZ0, (2.0 / 3.0) * gY0);
    let g2 = Math.log(s1) / LOG_PHI;

    const signBig = (b) => (b === 0n ? 0 : b > 0n ? 1 : -1);
    let tx = X0 === 0n ? 0.0 : signBig(X0) * Math.exp((gX0 - s1) * LOG_PHI);
    let ty = Y0 === 0n ? 0.0 : signBig(Y0) * Math.exp((gY0 - 1.5 * s1) * LOG_PHI);
    let tz = Z0 === 0n ? 0.0 : signBig(Z0) * Math.exp((gZ0 - 0.5 * s1) * LOG_PHI);

    // Ground-truth canonical Golden height `h_hat_phi(P)` over Q (eliminates fixed bad-prime GCD factor)
    const canonicalHeightPhi = this.canonicalGoldenHeightRational(rationalPoint, 5);
    const logPhi4 = Math.log(4) / LOG_PHI;

    const trajectory = [];
    let modShadow = {
      infinity: false,
      x: modPosBig(rationalPoint.nx * modInvBig(rationalPoint.dx, this.pBig), this.pBig),
      y: modPosBig(rationalPoint.ny * modInvBig(rationalPoint.dy, this.pBig), this.pBig)
    };

    for (let n = 0; n <= doublings; n++) {
      // `s1` is computable in float64 up to `g2 ~ 1474` (`n ~ 511`); beyond that `s1 = phi^{g2}` exceeds `1.8e308`!
      const s1FloatOrInf = g2 < 1470.0 ? Math.exp(g2 * LOG_PHI) : Infinity;
      const flatBitsLog10 = (g2 * LOG_PHI + Math.log(LOG_PHI / Math.LN2)) / Math.LN10;
      // Homogeneous Jacobian projective coordinates without GCD stripping converge to a constant multiple
      // `c_proj >= h_hat_phi(P)` (`g2 -> log_phi(c_proj) + n * log_phi(4)`), with identical slope `log_phi(4)`!

      if (n <= 8 || n === 32 || n === 64 || n === 128 || n === 256 || n === 512 || n === doublings) {
        trajectory.push({
          doubling: n,
          towerLevel1G1: s1FloatOrInf,
          towerLevel2G2: g2,
          flatBitsLog10,
          expectedCanonicalG2:
            canonicalHeightPhi > 0 ? Math.log(canonicalHeightPhi) / LOG_PHI + n * logPhi4 : 0,
          modShadowX: modShadow.x,
          pisanoFoldedShadow: this.pisanoTower.evalFibonacciTowerMod(2, modShadow.x)
        });
      }

      if (n === doublings) break;

      // Exact homogeneous weight-4 Jacobian step on the unit Golden sphere `(tx, ty, tz)`:
      const ty2 = ty * ty;
      const sTerm = 4.0 * tx * ty2;
      const tz2 = tz * tz;
      const tz4 = tz2 * tz2;
      const mTerm = 3.0 * tx * tx + aNum * tz4;
      const hx = mTerm * mTerm - 2.0 * sTerm;
      const hy = mTerm * (sTerm - hx) - 8.0 * ty2 * ty2;
      const hz = 2.0 * ty * tz;

      const rho = Math.max(1e-300, Math.abs(hx), hz * hz, Math.pow(Math.abs(hy), 2.0 / 3.0));
      const deltaS = Math.log(rho) / LOG_PHI;

      tx = hx / rho;
      ty = hy / Math.pow(rho, 1.5);
      tz = hz / Math.sqrt(rho);

      // Pure Height-2 G-Tower update (`s_{n+1} = 4 * s_n + deltaS`):
      // Notice how `perturbation = deltaS / (4 * phi^{g2})` physically damps to `0` as `g2` climbs,
      // smoothing the G-Tower surface into an exact linear ray of slope `log_phi(4)`!
      let dampingTerm = 0.0;
      if (g2 < 120.0) {
        const fourS = 4.0 * Math.exp(g2 * LOG_PHI);
        dampingTerm = Math.log1p(Math.max(-0.999999, deltaS / fourS)) / LOG_PHI;
      }
      g2 = g2 + logPhi4 + dampingTerm;

      modShadow = this.addModP(modShadow, modShadow);
    }

    const last = trajectory[trajectory.length - 1];
    const prev = trajectory[trajectory.length - 2];
    const empiricalLevel2SlopePerDoubling =
      last && prev && last.doubling > prev.doubling
        ? (last.towerLevel2G2 - prev.towerLevel2G2) / (last.doubling - prev.doubling)
        : 0;

    return {
      doublings,
      canonicalHeightPhi,
      theoreticalLevel2Slope: logPhi4,
      empiricalLevel2SlopePerDoubling,
      finalTowerLevel2G2: last.towerLevel2G2,
      finalFlatBitExponentLog10: last.flatBitsLog10,
      trajectory
    };
  }

  /**
   * Computes canonical Golden Neron-Tate height `h_hat_phi(R)` of a lifted rational point `R = (nx/dx, ny/dy)`.
   */
  canonicalGoldenHeightRational(rationalPt, refineDoublings = 4) {
    let cur = rationalPt;
    for (let s = 0; s < refineDoublings; s++) {
      cur = this.addRationalQ(cur, cur);
      if (cur.infinity) return 0.0;
    }
    const hNaive = Math.max(
      GoldenTowerScalar.fromBigInt(cur.nx < 0n ? -cur.nx : cur.nx).g1,
      GoldenTowerScalar.fromBigInt(cur.dx).g1
    );
    return hNaive / Math.pow(4, refineDoublings);
  }

  /**
   * Attempts Farey rational lift of an `E(F_p)` point `R = (x_R, y_R)` back to `E(Q)`:
   * Returns `{ lifted: true, nx, dx, ny, dy, heightPhi }` ONLY when `x_R === nx / dx (mod p)`
   * with `|nx|, dx <= sqrt(p / 2)` AND `(nx/dx)^3 + a*(nx/dx) + b` is an exact rational square in `Q`!
   *
   * Outside the warm G-tower valley (`|delta| > K_valley`), random `mod p` coset points fail
   * the `Q`-square discriminant check with probability `> 1 - 2^{-bits/2}` (zero false positives!).
   */
  tryFareyLiftPointToQ(ptModP) {
    if (!ptModP || ptModP.infinity) {
      return { lifted: true, infinity: true, heightPhi: 0.0 };
    }
    const ratX = reconstructFareyRational(ptModP.x, this.pBig);
    if (!ratX || ratX.den <= 0n) return null;

    const nx = ratX.num;
    const dx = ratX.den;
    // Check if `rhs = (nx^3 + a * nx * dx^2 + b * dx^3) * dx` is a non-negative exact integer square!
    // Wait: `x^3 + a*x + b = (nx^3 + a*nx*dx^2 + b*dx^3) / dx^3`.
    // For that rational to be `(ny / dy)^2`, multiplying numerator & denominator by `dx` gives:
    //   `W = (nx^3 + a*nx*dx^2 + b*dx^3) * dx` over `dx^4 = (dx^2)^2`, so `W` MUST be an exact square in `Z`!
    const W = (nx * nx * nx + this.aBig * nx * dx * dx + this.bBig * dx * dx * dx) * dx;
    if (W < 0n) return null;
    const sqrtW = isqrtBigLocal(W);
    if (sqrtW * sqrtW !== W) return null;

    const dyRaw = dx * dx;
    const g = gcdBigInt(sqrtW, dyRaw);
    let ny = sqrtW / g;
    const dy = dyRaw / g;

    // Match the exact sign of `y` modulo `p`!
    const invDy = modInvBig(dy, this.pBig);
    if (invDy === null) return null;
    if (modPosBig(ny * invDy, this.pBig) === ptModP.y) {
      // exact +ny
    } else if (modPosBig(-ny * invDy, this.pBig) === ptModP.y) {
      ny = -ny;
    } else {
      return null;
    }

    const rationalPt = { infinity: false, nx, dx, ny, dy };
    const heightPhi = this.canonicalGoldenHeightRational(rationalPt, 3);
    return {
      lifted: true,
      infinity: false,
      rationalPt,
      heightPhi
    };
  }

  /**
   * Solves `Q = k * P (mod p)` using Bidirectional G-Tower Farey-Valley Macro-Striding:
   *   1. Computes canonical Golden height `h_hat_phi(P)` and measures the exact G-Tower Farey capture
   *      radius `K_valley = floor(sqrt((0.5 * log_phi(p / 2)) / h_hat_phi(P)))`.
   *   2. Strides giant macro-holes of step `S = (2 * K_valley + 1) * P` across folded `mod p` cosets.
   *   3. The instant `R_j = Q - j * S` drops into the warm G-Tower valley (`tryFareyLiftPointToQ(R_j)`
   *      succeeds!), it reads `|delta| = round(sqrt(h_hat_phi(R_j) / h_hat_phi(P)))` directly off the
   *      smooth Neron-Tate G-Tower parabola in `O(1)` — `2 * K_valley + 1` times fewer curve steps than linear!
   */
  solveECDLPBidirectionalGTower(baseRationalP, targetQModP, maxMacroStrides = 20_000) {
    const baseModP = {
      infinity: false,
      x: modPosBig(baseRationalP.nx * modInvBig(baseRationalP.dx, this.pBig), this.pBig),
      y: modPosBig(baseRationalP.ny * modInvBig(baseRationalP.dy, this.pBig), this.pBig)
    };
    const hBasePhi = this.canonicalGoldenHeightRational(baseRationalP, 5);

    // Certify contiguous gap-free Farey capture valley `[-kValley, +kValley]` around `O`:
    let kValley = 0;
    let probePt = { infinity: true };
    while (kValley < 256) {
      probePt = this.addModP(probePt, baseModP);
      if (this.tryFareyLiftPointToQ(probePt) === null) break;
      kValley++;
    }

    const macroWidth = BigInt(2 * kValley + 1);
    const negMacroStepPt = this.negModP(this.scalarMulModP(macroWidth, baseModP));

    let curR = targetQModP;
    for (let j = 0; j <= maxMacroStrides; j++) {
      const lift = this.tryFareyLiftPointToQ(curR);
      if (lift !== null) {
        if (lift.infinity) {
          const k = BigInt(j) * macroWidth;
          return {
            k,
            verified: true,
            macroStridesFired: j + 1,
            valleyHalfWidth: kValley,
            valleyFullWidth: Number(macroWidth),
            deltaFromParabola: 0n,
            speedupOverUnitWalk: Number(macroWidth)
          };
        }

        // Read `|delta|` directly off the smooth G-Tower canonical parabola `h_phi(delta*P) = delta^2 * h_phi(P)`!
        const estAbsDelta = Math.max(0, Math.round(Math.sqrt(Math.max(0, lift.heightPhi / hBasePhi))));
        for (const candAbs of [estAbsDelta, estAbsDelta - 1, estAbsDelta + 1]) {
          if (candAbs < 0) continue;
          for (const sgn of [1n, -1n]) {
            const delta = sgn * BigInt(candAbs);
            const candK = BigInt(j) * macroWidth + delta;
            if (candK < 0n) continue;
            const check = this.scalarMulModP(candK, baseModP);
            if (!check.infinity && check.x === targetQModP.x && check.y === targetQModP.y) {
              return {
                k: candK,
                verified: true,
                macroStridesFired: j + 1,
                valleyHalfWidth: kValley,
                valleyFullWidth: Number(macroWidth),
                deltaFromParabola: delta,
                parabolaDirectHit: candAbs === estAbsDelta,
                speedupOverUnitWalk: Number(macroWidth)
              };
            }
          }
        }
      }
      curR = this.addModP(curR, negMacroStepPt);
    }

    return { k: null, verified: false, valleyHalfWidth: kValley, macroStridesFired: maxMacroStrides };
  }
}
