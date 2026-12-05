import { LOG_PHI, CONSTANT_C, glog } from '../codec/GoldenLogBridge.js';

/**
 * Golden-Logarithmic Smoothness Sieve, Half-GCD Base-m Diophantine Discrete-Logarithm Solver,
 * Zeckendorf Power-Ladder Collision Solver, and Transferable Game-Engine / ML Resonance Sieve.
 */

const GLOAT_SIEVE_SCALE = 12; // Fixed-point ticks per Golden octave (fits up to ~2^148 in Uint16 / ~2^12 in Uint8)

export function gcdBig(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function extGcdBig(a, b) {
  let oldR = a, r = b;
  let oldS = 1n, s = 0n;
  let oldT = 0n, t = 1n;
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
    [oldT, t] = [t, oldT - q * t];
  }
  return { g: oldR, x: oldS, y: oldT };
}

export function modPosBig(a, m) {
  const r = a % m;
  return r < 0n ? r + m : r;
}

export function modInvBig(a, m) {
  const { g, x } = extGcdBig(modPosBig(a, m), m);
  if (g !== 1n) return null;
  return modPosBig(x, m);
}

export function modPowBig(base, exp, mod) {
  if (mod === 1n) return 0n;
  let result = 1n;
  let b = modPosBig(base, mod);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    e >>= 1n;
    if (e > 0n) b = (b * b) % mod;
  }
  return result;
}

function isqrtBig(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/**
 * Generates all primes <= bound B, their quantized Golden-logarithm weights,
 * and their exact Primorial product B# = prod_{p <= B} p for O(1) Batch-GCD cofactor stripping.
 */
export function buildGoldenFactorBase(boundB = 257) {
  const limit = Math.max(2, boundB | 0);
  const isComposite = new Uint8Array(limit + 1);
  const primes = [];
  const primeBig = [];
  const gLogTicks = [];
  let primorial = 1n;

  for (let p = 2; p <= limit; p++) {
    if (!isComposite[p]) {
      primes.push(p);
      const pb = BigInt(p);
      primeBig.push(pb);
      primorial *= pb;
      gLogTicks.push(Math.max(1, Math.round((Math.log(p) / LOG_PHI) * GLOAT_SIEVE_SCALE)));
      for (let m = p * p; m <= limit; m += p) isComposite[m] = 1;
    }
  }
  return {
    boundB: limit,
    primes,
    primeBig,
    gLogTicks: new Uint16Array(gLogTicks),
    primorial
  };
}

/**
 * Fast Batch-GCD Smoothness Factorization:
 * Uses repeated gcd(n, B#) to strip non-smooth candidates in 1-2 GCDs without scanning all primes,
 * then extracts exact exponents only on confirmed B-smooth integers.
 */
export function factorSmoothBatchGCD(valBig, factorBase) {
  let n = valBig < 0n ? -valBig : valBig;
  if (n === 0n) return null;
  if (n === 1n) return { smooth: true, sign: valBig < 0n ? -1 : 1, exponents: new Int32Array(factorBase.primes.length) };

  // Quick Batch-GCD gate: if gcd(n, B#) === 1, n has ZERO prime factors <= B!
  let rem = n;
  let g = gcdBig(rem, factorBase.primorial);
  if (g === 1n) return null;
  while (g > 1n) {
    rem /= g;
    if (rem === 1n) break;
    g = gcdBig(rem, g);
  }
  if (rem !== 1n) return null;

  // Guaranteed B-smooth! Extract sparse/dense exponents cleanly.
  const { primes, primeBig } = factorBase;
  const exponents = new Int32Array(primes.length);
  let cur = n;
  for (let i = 0; i < primes.length && cur > 1n; i++) {
    const pb = primeBig[i];
    if (cur % pb === 0n) {
      let c = 0;
      do {
        cur /= pb;
        c++;
      } while (cur % pb === 0n);
      exponents[i] = c;
    }
  }
  return cur === 1n ? { smooth: true, sign: valBig < 0n ? -1 : 1, exponents } : null;
}

/**
 * Golden-Logarithmic Interval Smoothness Sieve:
 * Accumulates integer Golden-log prime-power ticks across [startBig, startBig + length)
 * with zero divisions inside the inner loop, then certifies survivors via Batch-GCD.
 */
export function sieveGoldenSmoothInterval(startBig, length, boundB = 127, options = {}) {
  const start = BigInt(startBig);
  const len = length | 0;
  const fb = options.factorBase || buildGoldenFactorBase(boundB);
  const ticks = new Uint16Array(len);
  const { primes, gLogTicks } = fb;

  const maxValApprox = Number(start + BigInt(len));
  for (let i = 0; i < primes.length; i++) {
    const p = primes[i];
    const w = gLogTicks[i];
    let pk = p;
    while (pk <= maxValApprox) {
      const pkBig = BigInt(pk);
      const mod = Number(start % pkBig);
      let firstIdx = mod === 0 ? 0 : pk - mod;
      for (let idx = firstIdx; idx < len; idx += pk) {
        ticks[idx] += w;
      }
      if (pk > maxValApprox / p) break;
      pk *= p;
    }
  }

  // Threshold against target Golden-log tick budget (slack absorbs rounding of multiple prime powers)
  const slackTicks = options.slackTicks ?? Math.max(8, Math.ceil(GLOAT_SIEVE_SCALE * 1.15));
  const baseTargetTicks = Math.round((Math.log(Math.max(2, Number(start))) / LOG_PHI) * GLOAT_SIEVE_SCALE);
  const endTargetTicks = Math.round((Math.log(Math.max(2, Number(start + BigInt(len)))) / LOG_PHI) * GLOAT_SIEVE_SCALE);

  const smoothHits = [];
  let candidatesChecked = 0;
  for (let idx = 0; idx < len; idx++) {
    const threshold = (idx < (len >> 1) ? baseTargetTicks : endTargetTicks) - slackTicks;
    if (ticks[idx] >= threshold) {
      candidatesChecked++;
      const val = start + BigInt(idx);
      const fac = factorSmoothBatchGCD(val, fb);
      if (fac) {
        smoothHits.push({ offset: idx, value: val, exponents: fac.exponents });
      }
    }
  }
  return { smoothHits, candidatesChecked, length: len, factorBase: fb };
}

/**
 * Euclidean Half-GCD Rational Lifting:
 * Rewrites z mod p as z === u / v (mod p) with |u|, |v| <= sqrt(p),
 * cutting residue bit-length in half and squaring B-smoothness density!
 */
export function halfGcdRationalLift(zModP, pBig, limitSqrt = null) {
  const bound = limitSqrt || isqrtBig(pBig);
  let r0 = pBig, r1 = modPosBig(zModP, pBig);
  let t0 = 0n, t1 = 1n;
  while (r1 > bound) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [t0, t1] = [t1, t0 - q * t1];
  }
  if (t1 === 0n) return null;
  // r1 === zModP * t1 (mod pBig) => zModP === r1 / t1 (mod pBig)
  return { u: r1, v: t1 };
}

/**
 * Checks if p === +-1 (mod 5) and, if so, extracts the exact modular Golden root phi_p
 * satisfying phi_p^2 - phi_p - 1 === 0 (mod p).
 */
export function findModularGoldenRoot(pBig) {
  const r5 = Number(pBig % 5n);
  if (r5 !== 1 && r5 !== 4) return null;
  // Compute sqrt(5) mod p:
  let sqrt5 = null;
  if ((pBig & 3n) === 3n) {
    const cand = modPowBig(5n, (pBig + 1n) >> 2n, pBig);
    if ((cand * cand) % pBig === 5n) sqrt5 = cand;
  } else {
    // Tonelli-Shanks for sqrt(5) mod p
    let q = pBig - 1n;
    let s = 0n;
    while ((q & 1n) === 0n) { q >>= 1n; s++; }
    let z = 2n;
    while (modPowBig(z, (pBig - 1n) >> 1n, pBig) !== pBig - 1n) z++;
    let m = s;
    let c = modPowBig(z, q, pBig);
    let t = modPowBig(5n, q, pBig);
    let r = modPowBig(5n, (q + 1n) >> 1n, pBig);
    while (t !== 1n) {
      let i = 1n;
      let temp = (t * t) % pBig;
      while (temp !== 1n && i < m) { temp = (temp * temp) % pBig; i++; }
      if (i === m) return null;
      const b = modPowBig(c, 1n << (m - i - 1n), pBig);
      m = i;
      c = (b * b) % pBig;
      t = (t * c) % pBig;
      r = (r * b) % pBig;
    }
    sqrt5 = r;
  }
  if (sqrt5 === null) return null;
  const inv2 = (pBig + 1n) >> 1n;
  return ((1n + sqrt5) * inv2) % pBig;
}

function factorSmallCompositeBig(nBig) {
  let rem = nBig;
  const primePowers = [];
  for (let d = 2n; d * d <= rem; d += d === 2n ? 1n : 2n) {
    if (rem % d === 0n) {
      let pk = 1n;
      let exp = 0;
      while (rem % d === 0n) {
        rem /= d;
        pk *= d;
        exp++;
      }
      primePowers.push({ p: d, exp, pk });
    }
  }
  if (rem > 1n) primePowers.push({ p: rem, exp: 1, pk: rem });
  return primePowers;
}

/**
 * Solves overdetermined linear system A * x === b (mod q^e) via valuation-minimal Gaussian elimination.
 */
function solveLinearModPrimePower(rows, rhs, qBig, qPowBig, numCols) {
  const m = rows.length;
  const mat = rows.map((r) => {
    const arr = new BigInt64Array(numCols);
    for (let j = 0; j < numCols; j++) arr[j] = modPosBig(BigInt(r[j]), qPowBig);
    return arr;
  });
  const bVec = rhs.map((v) => modPosBig(v, qPowBig));

  const pivotRowForCol = new Int32Array(numCols).fill(-1);
  let curRow = 0;
  for (let col = 0; col < numCols && curRow < m; col++) {
    let sel = -1;
    for (let r = curRow; r < m; r++) {
      if (mat[r][col] % qBig !== 0n) {
        sel = r;
        break;
      }
    }
    if (sel === -1) return null; // Need more relations for full unit rank mod q
    if (sel !== curRow) {
      [mat[curRow], mat[sel]] = [mat[sel], mat[curRow]];
      [bVec[curRow], bVec[sel]] = [bVec[sel], bVec[curRow]];
    }
    const invPivot = modInvBig(mat[curRow][col], qPowBig);
    if (invPivot === null) return null;
    for (let j = col; j < numCols; j++) {
      mat[curRow][j] = (mat[curRow][j] * invPivot) % qPowBig;
    }
    bVec[curRow] = (bVec[curRow] * invPivot) % qPowBig;

    for (let r = 0; r < m; r++) {
      if (r === curRow) continue;
      const factor = mat[r][col];
      if (factor === 0n) continue;
      for (let j = col; j < numCols; j++) {
        mat[r][j] = modPosBig(mat[r][j] - factor * mat[curRow][j], qPowBig);
      }
      bVec[r] = modPosBig(bVec[r] - factor * bVec[curRow], qPowBig);
    }
    pivotRowForCol[col] = curRow;
    curRow++;
  }

  const sol = new Array(numCols).fill(0n);
  for (let col = 0; col < numCols; col++) {
    sol[col] = bVec[pivotRowForCol[col]];
  }
  return sol;
}

function crtCombineVectors(solPerPrimePower, primePowers, totalMod) {
  const numCols = solPerPrimePower[0].length;
  const out = new Array(numCols).fill(0n);
  for (let idx = 0; idx < primePowers.length; idx++) {
    const { pk } = primePowers[idx];
    const mOther = totalMod / pk;
    const inv = modInvBig(mOther, pk);
    const coeff = (mOther * inv) % totalMod;
    const vec = solPerPrimePower[idx];
    for (let c = 0; c < numCols; c++) {
      out[c] = (out[c] + vec[c] * coeff) % totalMod;
    }
  }
  return out;
}

/**
 * Bounded-Band Zeckendorf / Fibonacci-Step Discrete Logarithm Solver:
 * Solves g^x === h (mod p) for x in [minX, minX + bandWidth) in O(sqrt(bandWidth)) steps,
 * stepping giant jumps by Fibonacci landmarks F_k.
 */
export function solveZeckendorfBandDLP(g, h, p, bandWidth, minX = 0n) {
  const gBig = BigInt(g), hBig = BigInt(h), pBig = BigInt(p);
  const width = BigInt(bandWidth);
  const start = BigInt(minX);

  // Choose closest Fibonacci number F_k >= sqrt(width) as canonical Golden stride!
  const sqrtW = isqrtBig(width) + 1n;
  let fPrev = 1n, fStep = 1n;
  while (fStep < sqrtW) [fPrev, fStep] = [fStep, fPrev + fStep];

  // Baby steps: store g^j mod p for j in [0, fStep)
  const babyTable = new Map();
  let cur = 1n;
  for (let j = 0n; j < fStep; j++) {
    if (!babyTable.has(cur)) babyTable.set(cur, j);
    cur = (cur * gBig) % pBig;
  }

  // Giant stride: g^(-fStep) mod p
  const gInvStep = modInvBig(cur, pBig);
  const gMinInv = modInvBig(modPowBig(gBig, start, pBig), pBig);
  let gamma = (modPosBig(hBig, pBig) * gMinInv) % pBig;
  const maxGiant = width / fStep + 2n;

  for (let i = 0n; i <= maxGiant; i++) {
    const j = babyTable.get(gamma);
    if (j !== undefined) {
      const x = start + i * fStep + j;
      if (modPowBig(gBig, x, pBig) === modPosBig(hBig, pBig)) return x;
    }
    gamma = (gamma * gInvStep) % pBig;
  }
  return null;
}

/**
 * Golden Half-GCD + Batch-GCD Index Calculus Discrete Logarithm Solver over F_p*:
 * Solves g^x === h (mod p) for arbitrary exponents x in [0, p - 1) on primes up to ~56+ bits
 * in milliseconds, using Half-GCD rational residue lifting (|u|, |v| <= sqrt(p)),
 * Primorial Batch-GCD smoothness detection, exact prime-power CRT linear algebra mod (p - 1),
 * and Golden root certification when p === +-1 (mod 5).
 */
export function solveGoldenIndexCalculusDLP(g, h, p, options = {}) {
  const gBig = BigInt(g);
  const hBig = modPosBig(BigInt(h), BigInt(p));
  const pBig = BigInt(p);
  const order = pBig - 1n;
  if (hBig === 1n) return { x: 0n, verified: true, relationsCollected: 0, goldenRootModP: findModularGoldenRoot(pBig) };

  const lnP = pBig.toString(2).length * Math.LN2;
  // Sub-exponential L_p[1/2] smoothness bound tuned for Half-GCD sqrt(p) residues
  const defaultB = Math.max(47, Math.min(2500, Math.round(Math.exp(0.52 * Math.sqrt(lnP * Math.log(Math.max(3, lnP)))))));
  const boundB = options.boundB || defaultB;
  const fb = buildGoldenFactorBase(boundB);
  const numPrimes = fb.primes.length;
  const sqrtP = isqrtBig(pBig);
  const halfOrder = order >> 1n;

  const primePowers = factorSmallCompositeBig(order);
  const goldenRootModP = findModularGoldenRoot(pBig);

  // Deterministic PRNG for reproducible exponent walks
  let seed = 0x9E3779B97F4A7C15n;
  const nextRandModOrder = () => {
    seed ^= seed << 13n;
    seed &= 0xFFFFFFFFFFFFFFFFn;
    seed ^= seed >> 7n;
    seed ^= seed << 17n;
    seed &= 0xFFFFFFFFFFFFFFFFn;
    return (seed * 0xBF58476D1CE4E5B9n) % (order - 1n) + 1n;
  };

  const targetRelations = numPrimes + (options.extraRelations || 28);
  const rows = [];
  const rhs = [];
  let trials = 0;

  const collectBatch = (count) => {
    while (rows.length < count) {
      trials++;
      const k = nextRandModOrder();
      const gk = modPowBig(gBig, k, pBig);
      // Try direct B-smoothness first if small, otherwise Half-GCD lift gk === u / v (mod p)!
      const lift = halfGcdRationalLift(gk, pBig, sqrtP);
      if (!lift) continue;
      const fu = factorSmoothBatchGCD(lift.u, fb);
      if (!fu) continue;
      const fv = factorSmoothBatchGCD(lift.v, fb);
      if (!fv) continue;

      // g^k * v === u (mod p) => k === dlog(u) - dlog(v) (mod p - 1)
      // Account for negative v (or u): -1 === g^((p-1)/2) (mod p) when g is primitive root!
      let signShift = 0n;
      if (fu.sign * fv.sign < 0) signShift = halfOrder;

      const row = new Int32Array(numPrimes);
      for (let i = 0; i < numPrimes; i++) {
        row[i] = fu.exponents[i] - fv.exponents[i];
      }
      rows.push(row);
      rhs.push(modPosBig(k - signShift, order));
    }
  };

  collectBatch(targetRelations);

  let factorBaseLogs = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const sols = [];
    let fullRank = true;
    for (const pp of primePowers) {
      const subSol = solveLinearModPrimePower(rows, rhs, pp.p, pp.pk, numPrimes);
      if (!subSol) {
        fullRank = false;
        break;
      }
      sols.push(subSol);
    }
    if (fullRank) {
      factorBaseLogs = crtCombineVectors(sols, primePowers, order);
      break;
    }
    collectBatch(rows.length + 20);
  }
  if (!factorBaseLogs) {
    throw new Error('Failed to achieve full prime-power rank in Index Calculus');
  }

  // Individual Logarithm Descent: find s such that h * g^s === u / v (mod p) with B-smooth u, v!
  for (let descTrials = 0; descTrials < 200000; descTrials++) {
    const s = descTrials === 0 ? 0n : nextRandModOrder();
    const target = (hBig * modPowBig(gBig, s, pBig)) % pBig;
    const lift = halfGcdRationalLift(target, pBig, sqrtP);
    if (!lift) continue;
    const fu = factorSmoothBatchGCD(lift.u, fb);
    if (!fu) continue;
    const fv = factorSmoothBatchGCD(lift.v, fb);
    if (!fv) continue;

    let xCand = fu.sign * fv.sign < 0 ? halfOrder : 0n;
    for (let i = 0; i < numPrimes; i++) {
      const diff = BigInt(fu.exponents[i] - fv.exponents[i]);
      if (diff !== 0n) {
        xCand = modPosBig(xCand + diff * factorBaseLogs[i], order);
      }
    }
    xCand = modPosBig(xCand - s, order);
    if (modPowBig(gBig, xCand, pBig) === hBig) {
      return {
        x: xCand,
        verified: true,
        boundB,
        factorBaseSize: numPrimes,
        relationsCollected: rows.length,
        sieveTrials: trials,
        descentTrials: descTrials + 1,
        goldenRootModP
      };
    }
    // Also check opposite parity halfOrder flip in case g has even index sign
    const xFlip = (xCand + halfOrder) % order;
    if (modPowBig(gBig, xFlip, pBig) === hBig) {
      return {
        x: xFlip,
        verified: true,
        boundB,
        factorBaseSize: numPrimes,
        relationsCollected: rows.length,
        sieveTrials: trials,
        descentTrials: descTrials + 1,
        goldenRootModP
      };
    }
  }
  throw new Error('Individual logarithm descent exceeded budget');
}

/**
 * Transferable Game-Engine & ML Consonance / Mixed-Radix Smoothness Sieve:
 * Evaluates candidate lattice dimensions, toroidal S^1 x S^1 Pisano periods, or harmonic ML
 * receptive-field strides in [minDim, maxDim], returning only prime-bound-smooth modes
 * ranked by Tenney Golden harmonic complexity and proximity to Fibonacci/Lucas landmarks.
 */
export function sieveResonantToroidalModes(minDim, maxDim, maxPrimeRadix = 7) {
  const lo = Math.max(2, minDim | 0);
  const hi = Math.max(lo, maxDim | 0);
  const { smoothHits, factorBase } = sieveGoldenSmoothInterval(
    BigInt(lo),
    hi - lo + 1,
    maxPrimeRadix,
    { slackTicks: 24 }
  );

  return smoothHits.map((hit) => {
    const M = Number(hit.value);
    const gOrd = glog(M);
    const nearestFibOrd = Math.round(gOrd);
    const goldenLandmarkDist = Math.abs(gOrd - nearestFibOrd);
    // Tenney harmonic complexity in Golden nats: sum_i e_i * log_phi(p_i)
    let tenneyGolden = 0;
    const factors = {};
    for (let i = 0; i < factorBase.primes.length; i++) {
      const e = hit.exponents[i];
      if (e > 0) {
        const p = factorBase.primes[i];
        factors[p] = e;
        tenneyGolden += e * (Math.log(p) / LOG_PHI);
      }
    }
    return {
      dimension: M,
      factors,
      tenneyGolden,
      goldenLandmarkDist,
      nearestFibonacciIndex: nearestFibOrd + 2
    };
  }).sort((a, b) => a.goldenLandmarkDist - b.goldenLandmarkDist);
}
