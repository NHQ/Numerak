/**
 * GoldenSemaevCurveSmoothingCracker.js
 *
 * Pure Zero-Hint-Bit Elliptic-Curve Semaev Summation-Polynomial ("Ice-Chunk Blasting" /
 * "Hole-Filling") Curve-Smoothing Engine & Closed-Loop Base-H_i (`log H_i`) Auto-Scaler.
 *
 * Core Mathematical Duality & Architecture:
 *  1. Fire-Hole Punching (Integer SIQS) <==> Ice-Chunk Blasting / Hole-Filling (EC Semaev):
 *     - On integers, `GoldenHarmonicLogSieve` punches macro-holes in `Q(x) = a x^2 + 2 b x + c`
 *       down through Gloat octaves to the Base-H_i (`log H_i`) harmonic floor until `Q(x)`
 *       factors over small primes `<= B`.
 *     - On a prime-field elliptic curve `E(F_p): y^2 = x^3 + a x + b`, raw points suffer from
 *       discontinuous `mod p` wraparound cliffs (`rho_1 = F * K / p ~ 0`).
 *     - "Blasting ice chunks / filling in holes" decomposes curve states via Semaev's m-th
 *       Summation Polynomials (`S_3(x_1, x_2, x_3) === 0 mod p`, `S_4(x_1, x_2, x_3, x_4) === 0 mod p`,
 *       and 3+3 `S_6` terrace collisions) over an unwrapped low-coordinate `mu_6`-canonical
 *       pinhole factor base `F_B = { O_i in E(F_p) : 0 < x_canon(O_i) < B, y(O_i) even }`.
 *
 *  2. Closed-Loop Curve Smoothness vs. Scale (`log H_i`) & Blasting Depth (`m = 1, 2, 3`):
 *     - Measures the Curve Smoothness Closure Ratio `Sigma_m(H_B) = E[Relations] / (K + 1)`
 *       and empirical `log H_i` residual gap `Delta H_i = hLog(x_canon) - H_B`:
 *         * Depth `m = 1` (Unblasted raw curve): `rho_1 = F * K / p` (frozen `mod p` cliff).
 *         * Depth `m = 2` (`S_3 / S_4` 2-sum hole filling): `K* ~ n^{1/3}`, `Ops ~ n^{2/3}` (`2^{0.667 b}`).
 *         * Depth `m = 3` (`S_4 / S_6` 3-sum blasting to `log H_i` floor): `K* ~ n^{1/5}`, `Ops ~ n^{3/5}` (`2^{0.600 b}`).
 *         * General `m`-sum asymptotic law: `K* ~ n^{1/(2m - 1)}`, `Ops ~ n^{m/(2m - 1)} -> n^{1/2}`!
 *     - Self-Scaling Decision Rule:
 *         * If `Sigma_m < 1.15` and `m < 3`: `NOT_BLASTED_ENOUGH` -> escalate blasting depth `m -> m + 1`.
 *         * If `Sigma_3 < 1.15` AT `m = 3` (already blasted all the way down to `log H_i`!):
 *           `SCALE_TOO_LOW_AT_LOG_HI_FLOOR` -> escalate Base-H_i scale `H_B -> H_B + Delta H_B`!
 *         * Once `Sigma >= 1.15`: `SMOOTH_SUPERCRITICAL_READY` -> relation graph percolates into a
 *           giant smooth component, collapsing the PURE ZERO-HINT-BIT private key `k` in one
 *           Markowitz sparse linear solve `mod n` (zero random walk, zero Pollard Rho, zero Kangaroo)!
 */

import { performance } from 'node:perf_hooks';
import { LOG_PHI, CONSTANT_C } from '../codec/GoldenLogBridge.js';
import { baseHiLog, baseHiExp } from './GoldenHarmonicLogSieve.js';
import {
  encodeBigIntResidualGloat,
  encodeBigIntResidualBaseHi,
  normalizePinholeObservation
} from './GoldenCascadePinholeHunter.js';
import { modPosBig, modInvBig, modPowBig } from './GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from './GoldenGTowerCurveDLP.js';
import { detectEisensteinGLV6 } from './GoldenMetaScalingEngine.js';
import { discoverCurveGeneratorOrderHasse } from './GoldenAutoScalingECCCracker.js';

// ============================================================================
// 1. EXACT SEMAEV SUMMATION POLYNOMIALS `S_3` & `S_4` OVER `F_p`
// ============================================================================

/**
 * Evaluates Semaev's 3rd Summation Polynomial `S_3(x1, x2, x3) mod p` on `E: y^2 = x^3 + a x + b`:
 *   `S_3(X_1, X_2, X_3) = (X_1 - X_2)^2 X_3^2 - 2((X_1 + X_2)(X_1 X_2 + a) + 2b) X_3 + (X_1 X_2 - a)^2 - 4b(X_1 + X_2)`
 * Vanishes `mod p` iff there exist curve points `P_i = (x_i, +-y_i)` such that `P_1 + P_2 + P_3 = O`!
 */
export function evalSemaevS3ModP(x1, x2, x3, a, b, p) {
  const pBig = BigInt(p);
  const X1 = modPosBig(BigInt(x1), pBig);
  const X2 = modPosBig(BigInt(x2), pBig);
  const X3 = modPosBig(BigInt(x3), pBig);
  const A = modPosBig(BigInt(a), pBig);
  const B = modPosBig(BigInt(b), pBig);

  const diff12 = modPosBig(X1 - X2, pBig);
  const sum12 = modPosBig(X1 + X2, pBig);
  const prod12 = (X1 * X2) % pBig;

  const c2 = (diff12 * diff12) % pBig;
  const c1 = modPosBig(-2n * (sum12 * ((prod12 + A) % pBig) + 2n * B), pBig);
  const prodMinusA = modPosBig(prod12 - A, pBig);
  const c0 = modPosBig(prodMinusA * prodMinusA - 4n * B * sum12, pBig);

  const x3Sq = (X3 * X3) % pBig;
  return modPosBig(c2 * x3Sq + c1 * X3 + c0, pBig);
}

/**
 * Returns the quadratic coefficients `{ A, B, C }` of `S_3(x1, x2, Z) = A Z^2 + B Z + C (mod p)`.
 */
export function semaevS3QuadraticCoeffsModP(x1, x2, a, b, p) {
  const pBig = BigInt(p);
  const X1 = modPosBig(BigInt(x1), pBig);
  const X2 = modPosBig(BigInt(x2), pBig);
  const aMod = modPosBig(BigInt(a), pBig);
  const bMod = modPosBig(BigInt(b), pBig);

  const diff = modPosBig(X1 - X2, pBig);
  const sum = (X1 + X2) % pBig;
  const prod = (X1 * X2) % pBig;
  const prodMinusA = modPosBig(prod - aMod, pBig);

  const A = (diff * diff) % pBig;
  const B = modPosBig(-2n * (sum * ((prod + aMod) % pBig) + 2n * bMod), pBig);
  const C = modPosBig(prodMinusA * prodMinusA - 4n * bMod * sum, pBig);
  return { A, B, C };
}

/**
 * Evaluates Semaev's 4th Summation Polynomial `S_4(x1, x2, x3, x4) = Res_Z(S_3(x1, x2, Z), S_3(x3, x4, Z)) mod p`.
 * Vanishes `mod p` iff there exist `P_i = (x_i, +-y_i)` with `P_1 + P_2 + P_3 + P_4 = O`!
 */
export function evalSemaevS4ModP(x1, x2, x3, x4, a, b, p) {
  const pBig = BigInt(p);
  const q12 = semaevS3QuadraticCoeffsModP(x1, x2, a, b, pBig);
  const q34 = semaevS3QuadraticCoeffsModP(x3, x4, a, b, pBig);

  const ac = modPosBig(q12.A * q34.C - q34.A * q12.C, pBig);
  const ab = modPosBig(q12.A * q34.B - q34.A * q12.B, pBig);
  const bc = modPosBig(q12.B * q34.C - q34.B * q12.C, pBig);
  return modPosBig(ac * ac - ab * bc, pBig);
}

// ============================================================================
// 2. UNWRAPPED `mu_6` PINHOLE FACTOR BASE & 3-STAGE CASCADE DUALITY PROBE
// ============================================================================

export function tonelliShanksSquareRootModP(rhsVal, pBig) {
  const p = BigInt(pBig);
  const n = modPosBig(BigInt(rhsVal), p);
  if (n === 0n) return 0n;
  if (modPowBig(n, (p - 1n) >> 1n, p) !== 1n) return null;

  if ((p & 3n) === 3n) {
    return modPowBig(n, (p + 1n) >> 2n, p);
  }

  let q = p - 1n;
  let s = 0n;
  while ((q & 1n) === 0n) {
    q >>= 1n;
    s++;
  }
  let z = 2n;
  while (modPowBig(z, (p - 1n) >> 1n, p) !== p - 1n) z++;

  let m = s;
  let c = modPowBig(z, q, p);
  let t = modPowBig(n, q, p);
  let r = modPowBig(n, (q + 1n) >> 1n, p);

  while (t !== 1n) {
    let i = 1n;
    let tmp = (t * t) % p;
    while (tmp !== 1n && i < m) {
      tmp = (tmp * tmp) % p;
      i++;
    }
    const bPow = modPowBig(c, 1n << (m - i - 1n), p);
    m = i;
    c = (bPow * bPow) % p;
    t = (t * c) % p;
    r = (r * bPow) % p;
  }
  return r;
}

/**
 * Canonicalizes any non-infinity curve point `pt = { x, y }` to its unique unwrapped
 * `mu_6` (or `mu_2` if `glv6 == null`) orbit representative `T_canon`:
 *   - `xCanon = min(x, beta*x mod p, beta^2*x mod p)`
 *   - even standard `y` (`(yCanon & 1n) === 0n`)
 * such that `T_canon = [gamma] * pt`, where `gamma = (yOdd ? -1 : +1) * lambda^c (mod ord)`.
 */
export function canonicalizeUnwrappedPointOrbit(pt, pBig, ordBig, glv6 = null) {
  const x0 = pt.x;
  let xCanon = x0;
  let c = 0;

  if (glv6 && glv6.enabled && x0 !== 0n) {
    const x1 = (x0 * glv6.beta) % pBig;
    const x2 = (x0 * glv6.beta2) % pBig;
    if (x1 < xCanon) {
      xCanon = x1;
      c = 1;
    }
    if (x2 < xCanon) {
      xCanon = x2;
      c = 2;
    }
  }

  const yOdd = Number(pt.y & 1n);
  const yCanon = yOdd === 0 ? pt.y : pBig - pt.y;
  let gamma = 1n;
  if (glv6 && glv6.enabled) {
    gamma = c === 0 ? 1n : c === 1 ? glv6.lambda : glv6.lambda2;
  }
  if (yOdd !== 0) {
    gamma = ordBig - gamma;
  }

  return {
    xCanon,
    yCanon,
    c,
    yOdd,
    rotSign: (c << 1) | yOdd,
    gammaModOrd: gamma % ordBig
  };
}

/**
 * Builds the unwrapped low-coordinate `mu_6`-canonical Pinhole Factor Base:
 *   `F_B = { O_i = (x_i, y_i) in E(F_p) : 1 <= x_i <= maxXBound, x_i = x_canon(O_i), (y_i & 1) == 0 }`
 * up to `targetSizeK` independent orbit generators.
 */
export function buildUnwrappedPinholeFactorBase(
  ec,
  ordBig,
  { targetSizeK = 64, maxXBound = null, glv6 = null } = {}
) {
  const p = ec.pBig;
  const a = modPosBig(ec.aBig, p);
  const b = modPosBig(ec.bBig, p);
  const points = [];
  const xToIndex = new Map();

  const limitX =
    maxXBound !== null
      ? BigInt(maxXBound)
      : BigInt(Math.max(32, Math.ceil(targetSizeK * 3.5)));

  for (let x = 1n; x <= limitX && points.length < targetSizeK; x++) {
    if (x >= p) break;
    if (glv6 && glv6.enabled) {
      const x1 = (x * glv6.beta) % p;
      const x2 = (x * glv6.beta2) % p;
      if (x1 < x || x2 < x) continue; // Already represented by a smaller canonical x!
    }
    const rhs = ((((x * x) % p) * x) % p + ((a * x) % p) + b) % p;
    if (rhs === 0n) continue; // Avoid 2-torsion y = 0
    let y = tonelliShanksSquareRootModP(rhs, p);
    if (y === null) continue;
    if ((y & 1n) === 1n) y = p - y; // Canonical even y!

    const pt = { infinity: false, x, y };
    // Ensure point lies in the prime-order subgroup if cofactor > 1
    if (!ec.scalarMulModP(ordBig, pt).infinity) continue;

    const idx = points.length;
    points.push({ index: idx, x, y });
    xToIndex.set(x, idx);
  }

  const maxCoordX = points.length > 0 ? points[points.length - 1].x : 1n;
  const effectiveLogHiScale = baseHiLog(maxCoordX > 1n ? maxCoordX : 2n);

  return {
    points,
    xToIndex,
    sizeK: points.length,
    maxCoordX,
    effectiveLogHiScale,
    symmetryFold: glv6 && glv6.enabled ? 6 : 2
  };
}

/**
 * Demonstrates the exact 3-Stage Pinhole Cascade equivalence between "Fire-Hole Punching"
 * (`GoldenCascadePinholeHunter`) and "Ice-Chunk Blasting / Hole-Filling" on `E(F_p)`:
 *   - Clause 0 (Macro Gate): `mod p` coset wraparound excess above Gloat terrace `B_terrace`
 *   - Clause 1 (Gloat Octave Terrace): quantized Golden sub-octave terrace `(x_canon - B_fb) >> shift`
 *   - Clause 2 (Base-H_i / `log H_i` Harmonic Floor): exact unwrapped residual `max(0, x_canon - B_fb)`
 *   - Clause 3 (HIT): `x_canon <= B_fb` and `x_canon in F_B` (hole completely filled!).
 */
export function traceCurveSemaevPinholeCascade(pt, factorBase, pBig, ordBig, glv6 = null) {
  const canon = canonicalizeUnwrappedPointOrbit(pt, pBig, ordBig, glv6);
  const bMax = factorBase.maxCoordX;
  const terraceBound = bMax << 6n;
  const gloatShift = BigInt(Math.max(1, bMax.toString(2).length - 2));

  const gateExcess = canon.xCanon > terraceBound ? canon.xCanon - terraceBound : 0n;
  const terraceExcess =
    gateExcess === 0n && canon.xCanon > bMax ? (canon.xCanon - bMax) >> gloatShift : 0n;
  const hitIndex = factorBase.xToIndex.get(canon.xCanon);
  const fineExcess =
    hitIndex !== undefined ? 0n : canon.xCanon > bMax ? canon.xCanon - bMax : 1n;

  const obs = normalizePinholeObservation({
    gate: gateExcess,
    terrace: terraceExcess,
    fine: fineExcess
  });

  const xLogHi = baseHiLog(canon.xCanon > 0n ? canon.xCanon : 1n);
  const deltaLogHi = Math.max(0.0, xLogHi - factorBase.effectiveLogHiScale);

  return {
    ...obs,
    xCanon: canon.xCanon,
    matchedFactorBaseIndex: hitIndex ?? null,
    gloatDescriptor: encodeBigIntResidualGloat(obs.residual),
    baseHiDescriptor: encodeBigIntResidualBaseHi(obs.residual),
    xLogHi: Number(xLogHi.toFixed(4)),
    scaleLogHi: Number(factorBase.effectiveLogHiScale.toFixed(4)),
    deltaLogHi: Number(deltaLogHi.toFixed(4))
  };
}

// ============================================================================
// 3. CURVE SMOOTHNESS VS. SCALE (`log H_i`) & BLASTING DEPTH (`m = 1, 2, 3`)
// ============================================================================

/**
 * Computes the exact optimal Semaev Factor-Base Scale `(K*, B*, H_B*)` and `log H_i` Terrace
 * Selectivity `sigma` for ANY pure zero-hint-bit prime-order bit scale `bits` at blasting depth `m`:
 *  - `m = 2` (`S_4` 2-sum collisions): `3*(F*K/2)^2` sums => `K* ~ (targetClosure * n / (3 * (F/2)^4))^{1/3}` (`O(2^{b/3})`)
 *  - `m = 3` (`S_6` 3-sum collisions): `(F^2 * C(K,3))` sums => `K* ~ (36 * targetClosure * n / (3 * F^4 * sigma))^{1/5}` (`O(2^{b/5})`)
 */
export function computeOptimalSemaevScaleForBits(
  bits,
  {
    blastingDepthM = 3,
    symmetryFold = 6,
    targetClosureRatio = 1.65,
    maxHashTableEntries = 8_000_000,
    anchorCountJ = 10
  } = {}
) {
  const b = Number(bits);
  const nApprox = Math.pow(2.0, b);
  const F = symmetryFold === 6 ? 6.0 : 2.0;

  if (blastingDepthM <= 1) {
    const kReq = Math.ceil((targetClosureRatio * nApprox) / F);
    const bReq = 2.0 * kReq;
    return {
      bits: b,
      blastingDepthM: 1,
      symmetryFold,
      optimalK: kReq,
      anchorCountJ,
      optimalMaxX: Math.round(bReq),
      optimalLogHiScale: Number(Math.log(Math.max(2.0, bReq)).toFixed(4)),
      terraceSelectivitySigma: 1.0,
      expectedBlastedSums: kReq,
      expectedClosureRatio: targetClosureRatio,
      asymptoticWidthExponent: 1.0,
      asymptoticOpsExponent: 1.0
    };
  }

  if (blastingDepthM === 2) {
    // Each independent 4-point S_4 relation `E1+E2+E3+E4 = O` has `C(4,2)/2 = 3` (2+2)-splits!
    // `E[indep S_4] = (1 - (1 - sigma)^3) * F * N_2^2 / (6 * n)`
    let sigma = 0.45;
    const capProb2 = 1.0 - Math.pow(1.0 - sigma, 3);
    let K = Math.max(
      14,
      Math.ceil(
        Math.pow((24.0 * targetClosureRatio * nApprox) / (capProb2 * Math.pow(F, 3.0)), 1.0 / 3.0)
      )
    );
    let M = K + anchorCountJ;
    let N2 = (F * M * (M - 1)) / 2.0;
    if (sigma * N2 > maxHashTableEntries) {
      K = Math.max(K, Math.ceil((4.0 * targetClosureRatio * nApprox) / (F * F * maxHashTableEntries)));
      M = K + anchorCountJ;
      N2 = (F * M * (M - 1)) / 2.0;
      sigma = Math.min(0.45, maxHashTableEntries / N2);
    }
    const maxX = Math.ceil(2.15 * K);
    const effCap2 = 1.0 - Math.pow(1.0 - sigma, 3);
    return {
      bits: b,
      blastingDepthM: 2,
      symmetryFold,
      optimalK: K,
      anchorCountJ,
      optimalMaxX: maxX,
      optimalLogHiScale: Number(Math.log(Math.max(2.0, maxX)).toFixed(4)),
      terraceSelectivitySigma: Number(sigma.toFixed(6)),
      expectedBlastedSums: Math.round(N2),
      expectedClosureRatio: Number(
        ((effCap2 * F * N2 * N2) / (6.0 * nApprox * (K + 1))).toFixed(3)
      ),
      asymptoticWidthExponent: Number((1.0 / 3.0).toFixed(4)),
      asymptoticOpsExponent: Number((2.0 / 3.0).toFixed(4))
    };
  }

  // `m = 3`: Each independent 6-point S_6 relation `E1+...+E6 = O` has `C(6,3)/2 = 10` distinct (3+3)-splits!
  // Filtering into a `log H_i` terrace of selectivity `sigma = 0.25` discards 75% of RAM/hits while keeping
  // `1 - (1 - 0.25)^10 = 94.37%` of all independent 6-point equations!
  // `E[indep S_6] = (1 - (1 - sigma)^10) * F * N_3^2 / (20 * n) = capProb * F^5 * M^6 / (720 * n) >= targetClosure * K`
  let sigma = 0.25;
  const capProb3 = 1.0 - Math.pow(1.0 - sigma, 10);
  let K = Math.max(
    18,
    Math.ceil(
      Math.pow((720.0 * targetClosureRatio * nApprox) / (capProb3 * Math.pow(F, 5.0)), 1.0 / 5.0)
    )
  );
  let M = K + anchorCountJ;
  let N3 = (F * F * M * (M - 1) * (M - 2)) / 6.0;

  if (sigma * N3 > maxHashTableEntries) {
    // When `sigma * N3 = maxHash` with small `sigma`, `1 - (1 - sigma)^10 ~ 10 * sigma = 10 * maxHash / N3`,
    // so `E[indep S_6] ~ (10 * maxHash / N3) * F * N3^2 / (20 * n) = maxHash * F * N3 / (2 * n)`!
    const mFromCap = Math.ceil(
      Math.sqrt((12.0 * targetClosureRatio * nApprox) / (Math.pow(F, 3.0) * maxHashTableEntries))
    );
    K = Math.max(K, Math.max(18, mFromCap - anchorCountJ));
    M = K + anchorCountJ;
    N3 = (F * F * M * (M - 1) * (M - 2)) / 6.0;
    sigma = Math.min(0.25, maxHashTableEntries / N3);
  }

  const maxX = Math.ceil(2.15 * K);
  const effCap3 = 1.0 - Math.pow(1.0 - sigma, 10);
  const expectedIndepColls = (effCap3 * F * N3 * N3) / (20.0 * nApprox);

  return {
    bits: b,
    blastingDepthM: 3,
    symmetryFold,
    optimalK: K,
    anchorCountJ,
    optimalMaxX: maxX,
    optimalLogHiScale: Number(Math.log(Math.max(2.0, maxX)).toFixed(4)),
    terraceSelectivitySigma: Number(sigma.toFixed(6)),
    expectedBlastedSums: Math.round(N3),
    expectedClosureRatio: Number((expectedIndepColls / Math.max(1, K + 1)).toFixed(3)),
    asymptoticWidthExponent: 0.2,
    asymptoticOpsExponent: 0.6
  };
}

/**
 * Analyzes Curve Smoothness at a given Base-H_i (`log H_i`) Factor-Base Scale `H_B` and Blasting Depth `m`,
 * diagnosing whether:
 *   1. `'NOT_BLASTED_ENOUGH'` (`m < 3` and blasting deeper reaches smoothness closure at current `H_B`),
 *   2. `'SCALE_TOO_LOW_AT_LOG_HI_FLOOR'` (already blasted all the way down to `m = 3` / `log H_i`, yet
 *      `Sigma_3 < targetClosureRatio` => `H_B` itself MUST scale up!), or
 *   3. `'SMOOTH_SUPERCRITICAL_READY'` (`Sigma_m >= targetClosureRatio`).
 */
export function analyzeCurveSmoothnessAndScaleDeficit({
  ec,
  G,
  Q,
  ordBig,
  glv6 = null,
  factorBase = null,
  logHiScale = null,
  blastingDepthM = 3,
  anchorCountJ = 10,
  probeSamples = 32,
  targetClosureRatio = 1.35,
  maxHashTableEntries = 8_000_000
}) {
  const p = ec.pBig;
  const nFloat = Number(ordBig);
  const pFloat = Number(p);
  const F = glv6 && glv6.enabled ? 6 : 2;

  let fb = factorBase;
  if (!fb) {
    const hVal = logHiScale !== null ? Number(logHiScale) : 4.0;
    const maxX = BigInt(Math.max(16, Math.round(baseHiExp(hVal))));
    const estK = Math.max(8, Number(maxX / 2n));
    fb = buildUnwrappedPinholeFactorBase(ec, ordBig, {
      targetSizeK: estK,
      maxXBound: maxX,
      glv6
    });
  }

  const K = Math.max(1, fb.sizeK);
  const M = K + anchorCountJ;
  const hScale = fb.effectiveLogHiScale;
  const pLogHi = baseHiLog(p);
  const dickmanU = pLogHi / Math.max(0.5, hScale);

  // Smoothness across depths `m = 1, 2, 3` at THIS fixed scale `H_B`:
  const rho1PointSmoothness = Math.min(1.0, (F * K) / pFloat);

  const N2 = (F * M * (M - 1)) / 2.0;
  const sigma2 = Math.min(0.45, maxHashTableEntries / Math.max(1.0, N2));
  const cap2 = 1.0 - Math.pow(1.0 - sigma2, 3);
  const rho2Coverage = 1.0 - Math.exp(-(F * N2) / pFloat);
  const expectedRelsM2 = (N2 * rho1PointSmoothness) + (cap2 * F * N2 * N2) / (6.0 * nFloat);
  const closureSigmaM2 = expectedRelsM2 / (K + 1);

  const N3 = M >= 3 ? (F * F * M * (M - 1) * (M - 2)) / 6.0 : 0.0;
  const sigma3 = Math.min(0.25, maxHashTableEntries / Math.max(1.0, N3));
  const cap3 = 1.0 - Math.pow(1.0 - sigma3, 10);
  const rho3Coverage = 1.0 - Math.exp(-(F * N3) / pFloat);
  const expectedRelsM3 = (N3 * rho1PointSmoothness) + (cap3 * F * N3 * N3) / (20.0 * nFloat);
  const closureSigmaM3 = expectedRelsM3 / (K + 1);

  const activeClosure =
    blastingDepthM <= 1
      ? rho1PointSmoothness
      : blastingDepthM === 2
        ? closureSigmaM2
        : closureSigmaM3;

  // Empirical `log H_i` cascade probe across deterministic zero-knowledge linear combinations `[a_t]G + [b_t]Q`:
  let sumDeltaLogHi = 0.0;
  let minDeltaLogHi = Infinity;
  let directCascadeHits = 0;
  let probePt = ec.addModP(G, Q);
  const stepPt = ec.addModP(ec.addModP(G, G), Q);

  for (let s = 0; s < probeSamples; s++) {
    if (!probePt.infinity) {
      const tr = traceCurveSemaevPinholeCascade(probePt, fb, p, ordBig, glv6);
      sumDeltaLogHi += tr.deltaLogHi;
      if (tr.deltaLogHi < minDeltaLogHi) minDeltaLogHi = tr.deltaLogHi;
      if (tr.hit) directCascadeHits++;
    }
    probePt = ec.addModP(probePt, stepPt);
  }
  const meanDeltaLogHi = probeSamples > 0 ? sumDeltaLogHi / probeSamples : 0.0;

  let diagnosis;
  let recommendedAction;
  let recommendedNextDepthM = blastingDepthM;
  let recommendedNextLogHiScale = hScale;

  if (activeClosure >= targetClosureRatio) {
    diagnosis = 'SMOOTH_SUPERCRITICAL_READY';
    recommendedAction = 'HARVEST_RELATIONS_AND_SOLVE_LINEAR_SYSTEM';
  } else if (blastingDepthM < 3 && closureSigmaM3 >= targetClosureRatio) {
    diagnosis = 'NOT_BLASTED_ENOUGH';
    recommendedNextDepthM = closureSigmaM2 >= targetClosureRatio && blastingDepthM < 2 ? 2 : 3;
    recommendedAction = `INCREASE_BLASTING_DEPTH(m=${blastingDepthM}->${recommendedNextDepthM})`;
  } else if (blastingDepthM < 3) {
    // Neither depth NOR current scale is enough yet: blast to log H_i floor (`m = 3`) first!
    diagnosis = 'NOT_BLASTED_ENOUGH';
    recommendedNextDepthM = 3;
    recommendedAction = `BLAST_DOWN_TO_LOG_HI_FLOOR(m=${blastingDepthM}->3)`;
  } else {
    // Already at `m = 3` (blasted all the way down to `log H_i`), and STILL `Sigma_3 < targetClosureRatio`!
    diagnosis = 'SCALE_TOO_LOW_AT_LOG_HI_FLOOR';
    // `Sigma_3 ~ K^5` (when `sigma3 == 1`) or `~ K^2` (when `sigma3 < 1` table-capped):
    const scalingExp = sigma3 < 0.99 ? 2.0 : 5.0;
    const deficitRatio = (targetClosureRatio * 1.25) / Math.max(1e-9, closureSigmaM3);
    const deltaH = Math.max(0.35, Math.log(deficitRatio) / scalingExp);
    const opt3 = computeOptimalSemaevScaleForBits(ordBig.toString(2).length, {
      blastingDepthM: 3,
      symmetryFold: F,
      targetClosureRatio: targetClosureRatio * 1.22,
      maxHashTableEntries,
      anchorCountJ
    });
    recommendedNextLogHiScale = Math.max(hScale + deltaH, opt3.optimalLogHiScale);
    recommendedAction = `ESCALATE_LOG_HI_SCALE(H_B=${hScale.toFixed(3)}->${recommendedNextLogHiScale.toFixed(3)})`;
  }

  return {
    fieldBits: p.toString(2).length,
    orderBits: ordBig.toString(2).length,
    symmetryFold: F,
    blastingDepthM,
    factorBaseSizeK: K,
    maxCoordX: fb.maxCoordX,
    scaleLogHi: Number(hScale.toFixed(4)),
    fieldLogHi: Number(pLogHi.toFixed(4)),
    dickmanRatioU: Number(dickmanU.toFixed(4)),
    smoothnessByDepth: {
      m1_rawPointSmoothness: Number(rho1PointSmoothness.toExponential(3)),
      m2_semaevS4Coverage: Number(rho2Coverage.toFixed(6)),
      m2_closureRatioSigma: Number(closureSigmaM2.toFixed(4)),
      m3_semaevS6Coverage: Number(rho3Coverage.toFixed(6)),
      m3_closureRatioSigma: Number(closureSigmaM3.toFixed(4))
    },
    activeClosureRatioSigma: Number(activeClosure.toFixed(4)),
    targetClosureRatio,
    empiricalCascadeProbe: {
      probeSamples,
      directCascadeHits,
      meanDeltaLogHi: Number(meanDeltaLogHi.toFixed(4)),
      minDeltaLogHi: Number((Number.isFinite(minDeltaLogHi) ? minDeltaLogHi : 0).toFixed(4))
    },
    diagnosis,
    recommendedAction,
    recommendedNextDepthM,
    recommendedNextLogHiScale: Number(recommendedNextLogHiScale.toFixed(4))
  };
}

// ============================================================================
// 4. MARKOWITZ SPARSE GAUSSIAN ELIMINATION MODULO PRIME ORDER `n`
// ============================================================================

/**
 * Solves a sparse relation system over prime field `Z / n Z`:
 *   Each relation in `relations` has `{ terms: Array<[colIdx, coeffBig]>, rhs: rhsBig }`
 *   representing `sum_{colIdx} coeff * x[colIdx] === rhs (mod n)`,
 *   where `colIdx in [0 .. K - 1]` are factor-base unknowns `z_i = log_G(O_i)` and
 *   `colIdx === targetKeyCol` (`K`) is the PURE ZERO-HINT-BIT secret key `k = log_G(Q)`!
 *
 * Uses Singleton Pruning (preserving `targetKeyCol`) + 2-Weight Zero-Fill Elimination +
 * Markowitz Minimum-Fill Pivoting + Exact Prime-Field Gauss-Jordan Core Reduction.
 */
export function solveSparseSemaevLinearSystemModN(relations, numCols, targetKeyCol, ordBig) {
  const t0 = performance.now();
  const n = BigInt(ordBig);

  // Normalize rows into `Map<col, coeff>` + `rhs`
  const rows = [];
  const colToRows = Array.from({ length: numCols }, () => new Set());

  for (const rel of relations) {
    const map = new Map();
    for (const [col, rawCoeff] of rel.terms) {
      const c = modPosBig(BigInt(rawCoeff), n);
      if (c === 0n) continue;
      const prev = map.get(col) || 0n;
      const next = (prev + c) % n;
      if (next === 0n) map.delete(col);
      else map.set(col, next);
    }
    if (map.size === 0) continue;
    const rIdx = rows.length;
    rows.push({
      active: true,
      coeffs: map,
      rhs: modPosBig(BigInt(rel.rhs), n)
    });
    for (const col of map.keys()) {
      colToRows[col].add(rIdx);
    }
  }

  let singletonPruned = 0;
  let weight2Merged = 0;

  // Phase 1: Iterative Singleton Pruning (NEVER prune `targetKeyCol`!)
  const singletonQueue = [];
  for (let c = 0; c < numCols; c++) {
    if (c !== targetKeyCol && colToRows[c].size === 1) {
      singletonQueue.push(c);
    }
  }
  while (singletonQueue.length > 0) {
    const c = singletonQueue.pop();
    if (c === targetKeyCol || colToRows[c].size !== 1) continue;
    const rIdx = colToRows[c].values().next().value;
    const row = rows[rIdx];
    if (!row || !row.active) continue;
    row.active = false;
    singletonPruned++;
    for (const otherCol of row.coeffs.keys()) {
      colToRows[otherCol].delete(rIdx);
      if (otherCol !== targetKeyCol && colToRows[otherCol].size === 1) {
        singletonQueue.push(otherCol);
      }
    }
    row.coeffs.clear();
  }

  // Helper: eliminate `pivotCol` using `pivotRowIdx` across all other rows containing `pivotCol`
  const eliminatePivot = (pivotCol, pivotRowIdx) => {
    const pRow = rows[pivotRowIdx];
    const pVal = pRow.coeffs.get(pivotCol);
    const invP = modInvBig(pVal, n);

    // Normalize pivot row so `pRow[pivotCol] == 1`
    if (invP !== 1n) {
      for (const [col, val] of pRow.coeffs.entries()) {
        pRow.coeffs.set(col, (val * invP) % n);
      }
      pRow.rhs = (pRow.rhs * invP) % n;
    }

    const targets = Array.from(colToRows[pivotCol]);
    for (const rIdx of targets) {
      if (rIdx === pivotRowIdx) continue;
      const tRow = rows[rIdx];
      if (!tRow.active) continue;
      const factor = tRow.coeffs.get(pivotCol);
      if (!factor) continue;

      tRow.coeffs.delete(pivotCol);
      colToRows[pivotCol].delete(rIdx);

      for (const [col, pCoeff] of pRow.coeffs.entries()) {
        if (col === pivotCol) continue;
        const sub = (factor * pCoeff) % n;
        const oldVal = tRow.coeffs.get(col) || 0n;
        const newVal = oldVal >= sub ? oldVal - sub : oldVal + n - sub;
        if (newVal === 0n) {
          if (oldVal !== 0n) {
            tRow.coeffs.delete(col);
            colToRows[col].delete(rIdx);
          }
        } else {
          if (oldVal === 0n) colToRows[col].add(rIdx);
          tRow.coeffs.set(col, newVal);
        }
      }

      const rhsSub = (factor * pRow.rhs) % n;
      tRow.rhs = tRow.rhs >= rhsSub ? tRow.rhs - rhsSub : tRow.rhs + n - rhsSub;

      if (tRow.coeffs.size === 0) {
        tRow.active = false;
      }
    }

    // Deactivate pivot row once eliminated from all remaining active equations
    // (we do not need back-substitution for non-target variables because `targetKeyCol` is NEVER eliminated!)
    pRow.active = false;
    for (const col of pRow.coeffs.keys()) {
      colToRows[col].delete(pivotRowIdx);
    }
    pRow.coeffs.clear();
  };

  // Phase 2: Markowitz Minimum-Fill Sparse Elimination of all `col != targetKeyCol`
  while (true) {
    // Check if any row has ALREADY isolated `targetKeyCol` alone!
    if (colToRows[targetKeyCol].size > 0) {
      for (const rIdx of colToRows[targetKeyCol]) {
        const r = rows[rIdx];
        if (r.active && r.coeffs.size === 1 && r.coeffs.has(targetKeyCol)) {
          const cVal = r.coeffs.get(targetKeyCol);
          const secretK = (r.rhs * modInvBig(cVal, n)) % n;
          return {
            solved: true,
            secretK,
            singletonPruned,
            weight2Merged,
            solveMs: Number((performance.now() - t0).toFixed(2))
          };
        }
      }
    }

    // Pick best column `c != targetKeyCol` with `colWeight >= 1` minimizing `(colWeight - 1) * (minRowWeight - 1)`
    let bestCol = -1;
    let bestRow = -1;
    let bestScore = Infinity;

    for (let c = 0; c < numCols; c++) {
      if (c === targetKeyCol) continue;
      const cSet = colToRows[c];
      const cw = cSet.size;
      if (cw === 0) continue;

      if (cw === 1) {
        bestCol = c;
        bestRow = cSet.values().next().value;
        bestScore = -1;
        break;
      }

      let minRw = Infinity;
      let chosenR = -1;
      for (const rIdx of cSet) {
        const rw = rows[rIdx].coeffs.size;
        if (rw < minRw) {
          minRw = rw;
          chosenR = rIdx;
          if (rw <= 2) break;
        }
      }
      const score = (cw - 1) * (minRw - 1);
      if (score < bestScore) {
        bestScore = score;
        bestCol = c;
        bestRow = chosenR;
        if (score <= 1) break;
      }
    }

    if (bestCol < 0) break;
    if (colToRows[bestCol].size === 2) weight2Merged++;
    eliminatePivot(bestCol, bestRow);
  }

  // Final check on `targetKeyCol`
  for (const rIdx of colToRows[targetKeyCol]) {
    const r = rows[rIdx];
    if (r.active && r.coeffs.size === 1 && r.coeffs.has(targetKeyCol)) {
      const cVal = r.coeffs.get(targetKeyCol);
      const secretK = (r.rhs * modInvBig(cVal, n)) % n;
      return {
        solved: true,
        secretK,
        singletonPruned,
        weight2Merged,
        solveMs: Number((performance.now() - t0).toFixed(2))
      };
    }
  }

  return {
    solved: false,
    secretK: null,
    singletonPruned,
    weight2Merged,
    remainingTargetRows: colToRows[targetKeyCol].size,
    solveMs: Number((performance.now() - t0).toFixed(2))
  };
}

// ============================================================================
// 5. ZERO-GC FLAT SEMAEV PINHOLE HASH TABLE (`Uint32Array`)
// ============================================================================

class FlatSemaevPinholeTable {
  constructor(capacityPow2 = 1 << 22) {
    let cap = 1024;
    while (cap < capacityPow2) cap <<= 1;
    this.capacity = cap;
    this.mask = cap - 1;
    this.used = new Uint8Array(cap);
    this.xLo = new Uint32Array(cap);
    this.xMid = new Uint32Array(cap);
    this.xHi = new Uint32Array(cap);
    this.pairId = new Uint32Array(cap);
    this.thirdAndRot = new Uint32Array(cap);
    this.size = 0;
  }

  clear() {
    this.used.fill(0);
    this.size = 0;
  }

  probeOrInsert(lo, mid, hi, pId, tRot) {
    let slot =
      ((Math.imul(lo ^ Math.imul(mid, 0x85ebca6b), 0x9e3779b1) ^
        Math.imul(hi, 0xc2b2ae35)) >>>
        0) &
      this.mask;

    while (this.used[slot] !== 0) {
      if (this.xLo[slot] === lo && this.xMid[slot] === mid && this.xHi[slot] === hi) {
        if (this.pairId[slot] === pId && this.thirdAndRot[slot] === tRot) {
          return null; // Exact duplicate hit
        }
        return {
          otherPairId: this.pairId[slot],
          otherThirdAndRot: this.thirdAndRot[slot]
        };
      }
      slot = (slot + 1) & this.mask;
    }

    if (this.size * 10 < this.capacity * 7) {
      this.used[slot] = 1;
      this.xLo[slot] = lo;
      this.xMid[slot] = mid;
      this.xHi[slot] = hi;
      this.pairId[slot] = pId;
      this.thirdAndRot[slot] = tRot;
      this.size++;
    }
    return null;
  }
}

// ============================================================================
// 6. WEBGPU + CPU SEMAEV ICE-CHUNK BLASTING WGSL & MONTGOMERY HELPERS
// ============================================================================

function montInv32(mBig) {
  const m = mBig & 0xffffffffn;
  let inv = 1n;
  for (let i = 0; i < 5; i++) {
    inv = (inv * (2n - ((m * inv) & 0xffffffffn))) & 0xffffffffn;
  }
  return Number((0x100000000n - inv) & 0xffffffffn);
}

function bigToLimbs(valBig, L) {
  let v = BigInt(valBig);
  const out = new Uint32Array(L);
  for (let i = 0; i < L; i++) {
    out[i] = Number(v & 0xffffffffn);
    v >>= 32n;
  }
  return out;
}

function generateSemaev3SumBlasterWGSL({ limbCount = 2, batchSize = 8, enableGlv6 = true } = {}) {
  const L = limbCount;
  const B = batchSize;

  const eqExpr = Array.from({ length: L }, (_, i) => `(a[${i}u] == b[${i}u])`).join(' && ');
  const isZeroExpr = Array.from({ length: L }, (_, i) => `(a[${i}u] == 0u)`).join(' && ');

  const geLines = [];
  for (let i = L - 1; i >= 1; i--) {
    geLines.push(`  if (a[${i}u] != b[${i}u]) { return a[${i}u] > b[${i}u]; }`);
  }
  geLines.push('  return a[0u] >= b[0u];');

  const selectLimbLines = ['  var out: array<u32, LIMBS>;'];
  for (let i = 0; i < L; i++) {
    selectLimbLines.push(`  out[${i}u] = select(f_val[${i}u], t_val[${i}u], cond);`);
  }
  selectLimbLines.push('  return out;');

  const subRawLines = ['  var out: array<u32, LIMBS>;', '  var borrow: u32 = 0u;'];
  for (let i = 0; i < L; i++) {
    subRawLines.push(`  { let ai = a[${i}u]; let bi = b[${i}u]; let d1 = ai - bi;`);
    subRawLines.push(`    let bw1 = select(0u, 1u, ai < bi); let d2 = d1 - borrow;`);
    subRawLines.push(`    let bw2 = select(0u, 1u, d1 < borrow); out[${i}u] = d2; borrow = bw1 + bw2; }`);
  }
  subRawLines.push('  return out;');

  const addModLines = ['  var s: array<u32, LIMBS>;', '  var c: u32 = 0u;'];
  for (let i = 0; i < L; i++) {
    addModLines.push(`  { let ai = a[${i}u]; let bi = b[${i}u]; let t1 = ai + bi;`);
    addModLines.push(`    let c1 = select(0u, 1u, t1 < ai); let t2 = t1 + c;`);
    addModLines.push(`    let c2 = select(0u, 1u, t2 < t1); s[${i}u] = t2; c = c1 + c2; }`);
  }
  addModLines.push('  if (c != 0u || geL(s, m)) { return subRawL(s, m); }');
  addModLines.push('  return s;');

  const ciosLines = [];
  for (let i = 0; i <= L; i++) ciosLines.push(`  var t${i}: u32 = 0u;`);
  for (let i = 0; i < L; i++) {
    ciosLines.push('  {');
    ciosLines.push('    var c: u32 = 0u;');
    for (let j = 0; j < L; j++) {
      ciosLines.push(`    let r${j} = mac32(t${j}, a[${i}u], b[${j}u], c); t${j} = r${j}.x; c = r${j}.y;`);
    }
    ciosLines.push(`    t${L} = t${L} + c;`);
    ciosLines.push('    let m_factor = t0 * m_inv32;');
    ciosLines.push('    let q0 = mac32(t0, m_factor, m[0u], 0u);');
    ciosLines.push('    var rc: u32 = q0.y;');
    for (let j = 1; j < L; j++) {
      ciosLines.push(`    let q${j} = mac32(t${j}, m_factor, m[${j}u], rc); t${j - 1} = q${j}.x; rc = q${j}.y;`);
    }
    ciosLines.push(`    t${L - 1} = t${L} + rc;`);
    ciosLines.push(`    t${L} = 0u;`);
    ciosLines.push('  }');
  }
  ciosLines.push(`  var out = array<u32, ${L}>(${Array.from({ length: L }, (_, i) => `t${i}`).join(', ')});`);
  ciosLines.push('  if (geL(out, m)) { out = subRawL(out, m); }');
  ciosLines.push('  return out;');

  // Pure Montgomery reduction `a_mont * R^{-1} mod m` (`b = 1` => zero `a*b` multiplications!)
  const redcLines = [];
  for (let i = 0; i < L; i++) redcLines.push(`  var t${i}: u32 = a[${i}u];`);
  redcLines.push(`  var t${L}: u32 = 0u;`);
  for (let i = 0; i < L; i++) {
    redcLines.push('  {');
    redcLines.push('    let m_factor = t0 * m_inv32;');
    redcLines.push('    let q0 = mac32(t0, m_factor, m[0u], 0u);');
    redcLines.push('    var rc: u32 = q0.y;');
    for (let j = 1; j < L; j++) {
      redcLines.push(`    let q${j} = mac32(t${j}, m_factor, m[${j}u], rc); t${j - 1} = q${j}.x; rc = q${j}.y;`);
    }
    redcLines.push(`    t${L - 1} = t${L} + rc;`);
    redcLines.push(`    t${L} = 0u;`);
    redcLines.push('  }');
  }
  redcLines.push(`  var out = array<u32, ${L}>(${Array.from({ length: L }, (_, i) => `t${i}`).join(', ')});`);
  redcLines.push('  if (geL(out, m)) { out = subRawL(out, m); }');
  redcLines.push('  return out;');

  const montInvLines = [
    '  var res = one_mont;',
    '  var base = a_mont;',
    ...Array.from({ length: L }, (_, i) => `  var e${i}: u32 = exp_words[${i}u];`),
    '  loop {',
    `    if (${Array.from({ length: L }, (_, i) => `e${i} == 0u`).join(' && ')}) { break; }`,
    '    if ((e0 & 1u) != 0u) { res = montMulL(res, base, p, p_inv32); }',
    ...Array.from({ length: L }, (_, i) =>
      i + 1 < L ? `    e${i} = (e${i} >> 1u) | (e${i + 1} << 31u);` : `    e${i} = e${i} >> 1u;`
    ),
    `    if (${Array.from({ length: L }, (_, i) => `e${i} != 0u`).join(' || ')}) { base = montMulL(base, base, p, p_inv32); }`,
    '  }',
    '  return res;'
  ];

  // Unwrapped Standard-Integer `mu_6` Canonicalizer:
  //   - `x0_std = montRedcL(wx, p, p_inv32)`
  //   - `x1_std = montMulL(wx, consts.beta_std, p, p_inv32)` == `(x * R) * beta * R^{-1} = beta * x mod p`!
  //   - `x2_std = p - (x0_std + x1_std mod p)`
  //   - `y_std  = montRedcL(wy, p, p_inv32)` => `y_odd = y_std[0u] & 1u`
  const canonUnwrappedFn = enableGlv6
    ? `
struct CanonUnwrapped {
  x_std: array<u32, ${L}>,
  rot_sign: u32,
};

fn canonicalizeUnwrapped6(
  wx: array<u32, ${L}>,
  wy: array<u32, ${L}>,
  p: array<u32, ${L}>,
  p_inv32: u32,
  beta_std: array<u32, ${L}>
) -> CanonUnwrapped {
  let x0 = montRedcL(wx, p, p_inv32);
  var x_best = x0;
  var c: u32 = 0u;

  if (!isZeroL(x0)) {
    let x1 = montMulL(wx, beta_std, p, p_inv32);
    let sum01 = addModL(x0, x1, p);
    let x2 = subRawL(p, sum01);

    let x1_lt = !geL(x1, x_best);
    if (x1_lt) {
      x_best = x1;
      c = 1u;
    }
    let x2_lt = !geL(x2, x_best);
    if (x2_lt) {
      x_best = x2;
      c = 2u;
    }
  }

  let y_std = montRedcL(wy, p, p_inv32);
  let y_odd = y_std[0u] & 1u;
  return CanonUnwrapped(x_best, (c << 1u) | y_odd);
}
`
    : `
struct CanonUnwrapped {
  x_std: array<u32, ${L}>,
  rot_sign: u32,
};

fn canonicalizeUnwrapped6(
  wx: array<u32, ${L}>,
  wy: array<u32, ${L}>,
  p: array<u32, ${L}>,
  p_inv32: u32,
  beta_std: array<u32, ${L}>
) -> CanonUnwrapped {
  let x0 = montRedcL(wx, p, p_inv32);
  let y_std = montRedcL(wy, p, p_inv32);
  return CanonUnwrapped(x0, y_std[0u] & 1u);
}
`;

  // Unrolled B-way batch addition `Q_pair + thirds[t_base + m]`
  const batchLines = [
    '    var valid_mask: u32 = 0u;',
    '    var cancel_mask: u32 = 0u;',
    '    var double_mask: u32 = 0u;'
  ];
  for (let m = 0; m < B; m++) {
    batchLines.push(`    var tx${m}: array<u32, ${L}>;`);
    batchLines.push(`    var ty${m}: array<u32, ${L}>;`);
    batchLines.push(`    var dx${m}: array<u32, ${L}>;`);
    if (m >= 1 && m < B - 1) batchLines.push(`    var pref${m}: array<u32, ${L}>;`);
  }

  for (let m = 0; m < B; m++) {
    batchLines.push('    {');
    batchLines.push(`      let t_idx = t_base + ${m}u;`);
    batchLines.push('      if (t_idx < params.total_thirds) {');
    batchLines.push(`        valid_mask = valid_mask | ${1 << m}u;`);
    batchLines.push('        let th = thirds[t_idx];');
    batchLines.push(`        tx${m} = th.tx; ty${m} = th.ty;`);
    batchLines.push(`        if (eqL(qx, tx${m})) {`);
    batchLines.push(`          if (eqL(qy, ty${m}) && !isZeroL(qy)) {`);
    batchLines.push(`            double_mask = double_mask | ${1 << m}u;`);
    batchLines.push(`            dx${m} = addModL(qy, qy, p);`);
    batchLines.push('          } else {');
    batchLines.push(`            cancel_mask = cancel_mask | ${1 << m}u;`);
    batchLines.push(`            dx${m} = consts.one_mont;`);
    batchLines.push('          }');
    batchLines.push('        } else {');
    batchLines.push(`          dx${m} = subModL(tx${m}, qx, p);`);
    batchLines.push('        }');
    batchLines.push('      } else {');
    batchLines.push(`        dx${m} = consts.one_mont;`);
    batchLines.push('      }');
    if (m === 1 && B > 2) {
      batchLines.push('      pref1 = montMulL(dx0, dx1, p, p_inv32);');
    } else if (m > 1 && m < B - 1) {
      batchLines.push(`      pref${m} = montMulL(pref${m - 1}, dx${m}, p, p_inv32);`);
    }
    batchLines.push('    }');
  }

  const totalProdExpr =
    B === 1
      ? 'dx0'
      : B === 2
        ? 'montMulL(dx0, dx1, p, p_inv32)'
        : `montMulL(pref${B - 2}, dx${B - 1}, p, p_inv32)`;
  batchLines.push(`    var inv_acc = montInvL(${totalProdExpr}, p, p_inv32, consts.one_mont, consts.p_minus2);`);

  for (let m = B - 1; m >= 0; m--) {
    batchLines.push('    {');
    if (m > 1) {
      batchLines.push(`      let inv_dx = montMulL(inv_acc, pref${m - 1}, p, p_inv32);`);
      batchLines.push(`      inv_acc = montMulL(inv_acc, dx${m}, p, p_inv32);`);
    } else if (m === 1) {
      batchLines.push('      let inv_dx = montMulL(inv_acc, dx0, p, p_inv32);');
      batchLines.push('      inv_acc = montMulL(inv_acc, dx1, p, p_inv32);');
    } else {
      batchLines.push('      let inv_dx = inv_acc;');
    }
    batchLines.push(`      if ((valid_mask & ${1 << m}u) != 0u) {`);
    batchLines.push(`        let t_idx = t_base + ${m}u;`);
    batchLines.push(`        if ((cancel_mask & ${1 << m}u) != 0u) {`);
    // Direct `P_u + e1(P_v) + e2(P_w) == O` zero-residual Semaev S_3 root!
    batchLines.push('          let slot = atomicAdd(&hit_count, 1u);');
    batchLines.push('          if (slot < params.max_hits) {');
    batchLines.push(
      `            hits[slot] = HitEntry(array<u32, ${L}>(${Array.from({ length: L }, () => '0u').join(', ')}), pair.pair_id, (t_idx << 4u) | 15u);`
    );
    batchLines.push('          }');
    batchLines.push('        } else {');
    batchLines.push(`          var dy: array<u32, ${L}>;`);
    batchLines.push(`          if ((double_mask & ${1 << m}u) != 0u) {`);
    batchLines.push('            let x2 = montMulL(qx, qx, p, p_inv32);');
    batchLines.push('            dy = addModL(montMulL(consts.three_mont, x2, p, p_inv32), consts.a_mont, p);');
    batchLines.push('          } else {');
    batchLines.push(`            dy = subModL(ty${m}, qy, p);`);
    batchLines.push('          }');
    batchLines.push('          let lam = montMulL(dy, inv_dx, p, p_inv32);');
    batchLines.push('          let lam2 = montMulL(lam, lam, p, p_inv32);');
    batchLines.push(`          let nx = subModL(subModL(lam2, qx, p), tx${m}, p);`);
    batchLines.push('          let ny = subModL(montMulL(lam, subModL(qx, nx, p), p, p_inv32), qy, p);');
    batchLines.push('          let cu = canonicalizeUnwrapped6(nx, ny, p, p_inv32, consts.beta_std);');
    batchLines.push('          if (!geL(cu.x_std, consts.terrace_max_x) || eqL(cu.x_std, consts.terrace_max_x)) {');
    batchLines.push('            let slot = atomicAdd(&hit_count, 1u);');
    batchLines.push('            if (slot < params.max_hits) {');
    batchLines.push('              hits[slot] = HitEntry(cu.x_std, pair.pair_id, (t_idx << 4u) | (cu.rot_sign & 15u));');
    batchLines.push('            }');
    batchLines.push('          }');
    batchLines.push('        }');
    batchLines.push('      }');
    batchLines.push('    }');
  }

  return /* wgsl */ `
const LIMBS: u32 = ${L}u;
const BATCH: u32 = ${B}u;

struct BlastParams {
  p_inv32: u32,
  pair_offset: u32,
  pair_count: u32,
  total_thirds: u32,
  max_hits: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
};

struct BlastConsts {
  p: array<u32, ${L}>,
  a_mont: array<u32, ${L}>,
  one_mont: array<u32, ${L}>,
  three_mont: array<u32, ${L}>,
  p_minus2: array<u32, ${L}>,
  beta_std: array<u32, ${L}>,
  terrace_max_x: array<u32, ${L}>,
};

struct PairEntry {
  qx: array<u32, ${L}>,
  qy: array<u32, ${L}>,
  start_third: u32,
  pair_id: u32,
};

struct ThirdEntry {
  tx: array<u32, ${L}>,
  ty: array<u32, ${L}>,
};

struct HitEntry {
  x_canon: array<u32, ${L}>,
  pair_id: u32,
  third_and_rot: u32,
};

@group(0) @binding(0) var<uniform> params: BlastParams;
@group(0) @binding(1) var<storage, read> consts: BlastConsts;
@group(0) @binding(2) var<storage, read> pairs: array<PairEntry>;
@group(0) @binding(3) var<storage, read> thirds: array<ThirdEntry>;
@group(0) @binding(4) var<storage, read_write> hit_count: atomic<u32>;
@group(0) @binding(5) var<storage, read_write> hits: array<HitEntry>;

fn eqL(a: array<u32, ${L}>, b: array<u32, ${L}>) -> bool {
  return ${eqExpr};
}

fn isZeroL(a: array<u32, ${L}>) -> bool {
  return ${isZeroExpr};
}

fn geL(a: array<u32, ${L}>, b: array<u32, ${L}>) -> bool {
${geLines.join('\n')}
}

fn selectL(f_val: array<u32, ${L}>, t_val: array<u32, ${L}>, cond: bool) -> array<u32, ${L}> {
${selectLimbLines.join('\n')}
}

fn subRawL(a: array<u32, ${L}>, b: array<u32, ${L}>) -> array<u32, ${L}> {
${subRawLines.join('\n')}
}

fn addModL(a: array<u32, ${L}>, b: array<u32, ${L}>, m: array<u32, ${L}>) -> array<u32, ${L}> {
${addModLines.join('\n')}
}

fn subModL(a: array<u32, ${L}>, b: array<u32, ${L}>, m: array<u32, ${L}>) -> array<u32, ${L}> {
  if (geL(a, b)) {
    return subRawL(a, b);
  }
  let diff = subRawL(b, a);
  return subRawL(m, diff);
}

fn mul32(a: u32, b: u32) -> vec2<u32> {
  let a0 = a & 0xFFFFu;
  let a1 = a >> 16u;
  let b0 = b & 0xFFFFu;
  let b1 = b >> 16u;
  let p00 = a0 * b0;
  let p01 = a0 * b1;
  let p10 = a1 * b0;
  let p11 = a1 * b1;
  let mid = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
  let lo = (p00 & 0xFFFFu) | (mid << 16u);
  let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid >> 16u);
  return vec2<u32>(lo, hi);
}

fn mac32(acc: u32, x: u32, y: u32, carry: u32) -> vec2<u32> {
  let prod = mul32(x, y);
  let s1 = prod.x + acc;
  let c1 = select(0u, 1u, s1 < prod.x);
  let s2 = s1 + carry;
  let c2 = select(0u, 1u, s2 < s1);
  return vec2<u32>(s2, prod.y + c1 + c2);
}

fn montMulL(a: array<u32, ${L}>, b: array<u32, ${L}>, m: array<u32, ${L}>, m_inv32: u32) -> array<u32, ${L}> {
${ciosLines.join('\n')}
}

fn montRedcL(a: array<u32, ${L}>, m: array<u32, ${L}>, m_inv32: u32) -> array<u32, ${L}> {
${redcLines.join('\n')}
}

fn montInvL(
  a_mont: array<u32, ${L}>,
  p: array<u32, ${L}>,
  p_inv32: u32,
  one_mont: array<u32, ${L}>,
  exp_words: array<u32, ${L}>
) -> array<u32, ${L}> {
${montInvLines.join('\n')}
}
${canonUnwrappedFn}

@compute @workgroup_size(64)
fn blast_3sums(@builtin(global_invocation_id) gid: vec3<u32>) {
  let local_idx = gid.x;
  if (local_idx >= params.pair_count) {
    return;
  }

  let pair = pairs[params.pair_offset + local_idx];
  let qx = pair.qx;
  let qy = pair.qy;
  let p = consts.p;
  let p_inv32 = params.p_inv32;

  var t_base: u32 = pair.start_third;
  loop {
    if (t_base >= params.total_thirds) {
      break;
    }
${batchLines.join('\n')}
    t_base = t_base + BATCH;
  }
}
`;
}

// ============================================================================
// 7. PURE ZERO-HINT-BIT SEMAEV CURVE-SMOOTHING CRACKER (CPU + WEBGPU)
// ============================================================================

function splitMix64Scalar(seedBig, ordBig) {
  let z = (BigInt(seedBig) + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
  z = (z ^ (z >> 31n)) & 0xffffffffffffffffn;
  const z2 = ((z * 0x9e3779b97f4a7c15n) ^ (z >> 17n)) & 0xffffffffffffffffn;
  const wide = (z << 64n) | z2;
  return (wide % (ordBig - 1n)) + 1n;
}

export class GoldenSemaevCurveSmoothingCrackerWebGPU {
  constructor(device = null) {
    this.device = device;
    this.pipelineCache = new Map();
  }

  getOrCompilePipeline(limbCount, batchSize, enableGlv6) {
    const key = `semaev_${limbCount}_${batchSize}_${enableGlv6 ? 6 : 2}`;
    let cached = this.pipelineCache.get(key);
    if (cached) return cached;

    const code = generateSemaev3SumBlasterWGSL({ limbCount, batchSize, enableGlv6 });
    const module = this.device.createShaderModule({ code });
    const bgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ]
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [bgl] });
    const pipeline = this.device.createComputePipeline({
      layout,
      compute: { module, entryPoint: 'blast_3sums' }
    });
    cached = { key, bgl, pipeline };
    this.pipelineCache.set(key, cached);
    return cached;
  }

  /**
   * Builds the extended basis `P_0 .. P_{K-1}` (factor base) + `P_K .. P_{K+J-1}` (blind mixed
   * anchors `A_r = [alpha_r] G + [beta_r] Q`), orientations `e_0 .. e_{F-1}`, and converts any
   * linear expression over `P_u` into a sparse linear equation over `(z_0 .. z_{K-1}, k)` mod `n`!
   */
  _buildExtendedBasisAndHelpers(ec, G, Q, ordBig, factorBase, anchorCountJ, glv6) {
    const p = ec.pBig;
    const n = ordBig;
    const K = factorBase.sizeK;
    const F = glv6 && glv6.enabled ? 6 : 2;

    const orientMul =
      F === 6
        ? [1n, glv6.lambda, glv6.lambda2, n - 1n, modPosBig(-glv6.lambda, n), modPosBig(-glv6.lambda2, n)]
        : [1n, n - 1n];

    const orientPoint = (pt, m) => {
      if (F === 6) {
        const c = m % 3;
        const neg = m >= 3;
        const rx = c === 0 ? pt.x : c === 1 ? (pt.x * glv6.beta) % p : (pt.x * glv6.beta2) % p;
        const ry = neg ? p - pt.y : pt.y;
        return { infinity: false, x: rx, y: ry };
      }
      return m === 0 ? pt : { infinity: false, x: pt.x, y: p - pt.y };
    };

    const gammaFromRotSign = (rotSign) => {
      const c = rotSign >>> 1;
      const yOdd = rotSign & 1;
      let g = 1n;
      if (F === 6) {
        g = c === 0 ? 1n : c === 1 ? glv6.lambda : glv6.lambda2;
      }
      return yOdd === 0 ? g : modPosBig(-g, n);
    };

    const basisPoints = factorBase.points.map((fp) => ({
      isAnchor: false,
      fbIndex: fp.index,
      x: fp.x,
      y: fp.y,
      alpha: 0n,
      beta: 0n
    }));

    const seedBase = (G.x ^ (Q.x << 7n) ^ p) & 0xffffffffffffffffn;
    let salt = 1n;
    while (basisPoints.length < K + anchorCountJ) {
      let alpha = splitMix64Scalar(seedBase + salt * 89n, n);
      let beta = splitMix64Scalar(seedBase + salt * 233n + 17n, n);
      salt++;
      const aG = ec.scalarMulModP(alpha, G);
      const bQ = ec.scalarMulModP(beta, Q);
      let pt = ec.addModP(aG, bQ);
      if (pt.infinity || pt.y === 0n) continue;
      // Canonicalize anchor parity so `(pt.y & 1n) === 0n` uniformly
      if ((pt.y & 1n) === 1n) {
        pt = { infinity: false, x: pt.x, y: p - pt.y };
        alpha = modPosBig(-alpha, n);
        beta = modPosBig(-beta, n);
      }
      // Avoid accidental duplicate of an existing factor-base orbit
      const canon = canonicalizeUnwrappedPointOrbit(pt, p, n, glv6);
      if (factorBase.xToIndex.has(canon.xCanon)) continue;

      basisPoints.push({
        isAnchor: true,
        fbIndex: -1,
        x: pt.x,
        y: pt.y,
        alpha,
        beta
      });
    }

    const targetKeyCol = K;
    const numCols = K + 1;

    // Accumulates `mult * log_G(P_u)` into `{ terms, rhs }`:
    //   - If `P_u` is `O_i`: adds `(i, +mult)` to LHS `terms`.
    //   - If `P_u` is `A_r = [alpha]G + [beta]Q`: adds `(K, +mult * beta)` to LHS `terms`
    //     and subtracts `mult * alpha` from RHS (since `log_G(G) = 1`)!
    const accumulateBasisTerm = (uIdx, multModN, termsArr, rhsObj) => {
      const mVal = modPosBig(multModN, n);
      if (mVal === 0n) return;
      const bp = basisPoints[uIdx];
      if (!bp.isAnchor) {
        termsArr.push([bp.fbIndex, mVal]);
      } else {
        termsArr.push([targetKeyCol, (mVal * bp.beta) % n]);
        rhsObj.rhs = modPosBig(rhsObj.rhs - ((mVal * bp.alpha) % n), n);
      }
    };

    return {
      K,
      M: basisPoints.length,
      F,
      basisPoints,
      orientMul,
      orientPoint,
      gammaFromRotSign,
      targetKeyCol,
      numCols,
      accumulateBasisTerm
    };
  }

  /**
   * Executes one Semaev Blasting Wave at `(factorBase, blastingDepthM)` on CPU (exact fallback
   * or small curves) or WebGPU (high-throughput Montgomery 8-way batch blaster).
   */
  async _executeBlastingPass({
    ec,
    G,
    Q,
    ordBig,
    glv6,
    factorBase,
    blastingDepthM = 3,
    anchorCountJ = 10,
    terraceSelectivitySigma = 1.0,
    forceCPU = false
  }) {
    const t0 = performance.now();
    const p = ec.pBig;
    const n = ordBig;
    const helper = this._buildExtendedBasisAndHelpers(ec, G, Q, n, factorBase, anchorCountJ, glv6);
    const {
      K,
      M,
      F,
      basisPoints,
      orientMul,
      orientPoint,
      gammaFromRotSign,
      targetKeyCol,
      numCols,
      accumulateBasisTerm
    } = helper;

    const relations = [];
    let semaevS3DirectCount = 0;
    let semaevS4Count = 0;
    let semaevS6Count = 0;
    let totalBlastedOps = 0;
    let gpuMs = 0;

    // Compute unwrapped `log H_i` terrace cutoff `terraceMaxX`:
    // Canonical `x_canon = min_{c in 0..F/2-1} (beta^c x mod p)` has max ~ `p`, and density `(F/2) / p` near 0;
    // for `sigma == 1.0`, `terraceMaxX = p - 1`; for `sigma < 1.0`, `terraceMaxX = max(B_fb, floor(p * sigma / (F / 2)))`.
    const halfFold = BigInt(F >> 1);
    let terraceMaxX = p - 1n;
    if (terraceSelectivitySigma < 0.999) {
      const scaledP = (p * BigInt(Math.max(1, Math.round(terraceSelectivitySigma * 1_000_000)))) / (1_000_000n * halfFold);
      terraceMaxX = scaledP > factorBase.maxCoordX ? scaledP : factorBase.maxCoordX;
    }

    // 1. Precompute all oriented 2-sums `Q_pair = P_u + e_{m1}(P_v)` (`0 <= u < v < M`, `m1 in 0..F-1`)
    //    using 32-way Montgomery batch inversion on CPU so setup is sub-millisecond!
    const rawPairSpecs = [];
    for (let u = 0; u < M; u++) {
      for (let v = u + 1; v < M; v++) {
        for (let m1 = 0; m1 < F; m1++) {
          rawPairSpecs.push({ u, v, m1 });
        }
      }
    }

    // Interleave pairs by a coprime Fibonacci/Golden stride so every GPU wave uniformly spans ALL variables `0..M-1`!
    const numRawPairs = rawPairSpecs.length;
    let goldenStride = Math.max(1, Math.floor(numRawPairs * 0.6180339887498949));
    const gcdInt = (a, b) => {
      let x = a;
      let y = b;
      while (y !== 0) {
        const t = x % y;
        x = y;
        y = t;
      }
      return x;
    };
    while (numRawPairs > 1 && gcdInt(goldenStride, numRawPairs) !== 1) {
      goldenStride++;
    }

    const pairPts = [];
    const pairMeta = []; // `{ u, v, m1 }`

    const BATCH_CPU = 64;
    const dxBuf = new Array(BATCH_CPU);
    const prefBuf = new Array(BATCH_CPU);

    for (let base = 0; base < numRawPairs; base += BATCH_CPU) {
      const cnt = Math.min(BATCH_CPU, numRawPairs - base);
      let acc = 1n;
      const specs = new Array(cnt);
      const pvPts = new Array(cnt);
      const special = new Uint8Array(cnt);

      for (let k = 0; k < cnt; k++) {
        const idx = (base + k) * goldenStride % numRawPairs;
        const sp = rawPairSpecs[idx];
        specs[k] = sp;
        const pu = basisPoints[sp.u];
        const pv = orientPoint(basisPoints[sp.v], sp.m1);
        pvPts[k] = pv;
        if (pu.x === pv.x) {
          special[k] = 1;
          dxBuf[k] = 1n;
        } else {
          special[k] = 0;
          dxBuf[k] = pv.x >= pu.x ? pv.x - pu.x : pv.x + p - pu.x;
        }
        prefBuf[k] = acc;
        acc = (acc * dxBuf[k]) % p;
      }

      let invAcc = modInvBig(acc, p);
      const computed = new Array(cnt);
      for (let k = cnt - 1; k >= 0; k--) {
        const sp = specs[k];
        const pu = basisPoints[sp.u];
        const pv = pvPts[k];
        if (special[k]) {
          computed[k] = ec.addModP(pu, pv);
        } else {
          const invDx = (invAcc * prefBuf[k]) % p;
          invAcc = (invAcc * dxBuf[k]) % p;
          const dy = pv.y >= pu.y ? pv.y - pu.y : pv.y + p - pu.y;
          const lam = (dy * invDx) % p;
          let nx = (lam * lam - pu.x - pv.x) % p;
          if (nx < 0n) nx += p;
          let ny = (lam * (pu.x - nx) - pu.y) % p;
          if (ny < 0n) ny += p;
          computed[k] = { infinity: false, x: nx, y: ny };
        }
      }

      for (let k = 0; k < cnt; k++) {
        const sp = specs[k];
        const qPt = computed[k];
        totalBlastedOps++;
        if (qPt.infinity) {
          const terms = [];
          const rhsObj = { rhs: 0n };
          accumulateBasisTerm(sp.u, 1n, terms, rhsObj);
          accumulateBasisTerm(sp.v, orientMul[sp.m1], terms, rhsObj);
          relations.push({ terms, rhs: rhsObj.rhs, kind: 'S2_direct' });
          continue;
        }

        // Check direct 2-sum -> factor-base Semaev `S_3` pinhole hit (`P_u + e_{m1}(P_v) = +-psi^{-c}(O_r)`):
        const canon2 = canonicalizeUnwrappedPointOrbit(qPt, p, n, glv6);
        const fbHit = factorBase.xToIndex.get(canon2.xCanon);
        if (fbHit !== undefined && fbHit !== sp.u && fbHit !== sp.v) {
          const terms = [];
          const rhsObj = { rhs: 0n };
          accumulateBasisTerm(sp.u, canon2.gammaModOrd, terms, rhsObj);
          accumulateBasisTerm(sp.v, (canon2.gammaModOrd * orientMul[sp.m1]) % n, terms, rhsObj);
          terms.push([fbHit, n - 1n]);
          relations.push({
            terms,
            rhs: rhsObj.rhs,
            kind: 'S3_direct',
            s3Coords: [
              basisPoints[sp.u].x,
              orientPoint(basisPoints[sp.v], sp.m1).x,
              factorBase.points[fbHit].x
            ]
          });
          semaevS3DirectCount++;
        }

        if (blastingDepthM >= 3 && sp.v < M - 1) {
          const pId = pairMeta.length;
          pairMeta.push({ u: sp.u, v: sp.v, m1: sp.m1, qx: qPt.x, qy: qPt.y });
          pairPts.push(qPt);
        } else if (blastingDepthM === 2) {
          pairMeta.push({ u: sp.u, v: sp.v, m1: sp.m1, qx: qPt.x, qy: qPt.y, canon2 });
        }
      }
    }

    if (blastingDepthM <= 1) {
      const solveRes = solveSparseSemaevLinearSystemModN(relations, numCols, targetKeyCol, n);
      return {
        ...solveRes,
        relationsHarvested: relations.length,
        semaevS3DirectCount,
        semaevS4Count,
        semaevS6Count,
        totalBlastedOps,
        gpuMs: 0,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        relationsSample: relations.slice(0, 4)
      };
    }

    // Depth `m = 2`: harvest `S_4` 2-sum collisions in `FlatSemaevPinholeTable`
    if (blastingDepthM === 2) {
      const table = new FlatSemaevPinholeTable(Math.min(1 << 23, Math.max(2048, pairMeta.length * 2)));
      for (let pId = 0; pId < pairMeta.length; pId++) {
        const pm = pairMeta[pId];
        const xVal = pm.canon2.xCanon;
        if (xVal > terraceMaxX) continue;
        const lo = Number(xVal & 0xffffffffn);
        const mid = Number((xVal >> 32n) & 0xffffffffn);
        const hi = Number((xVal >> 64n) & 0xffffffffn);
        const hit = table.probeOrInsert(lo, mid, hi, pId, pm.canon2.rotSign);
        if (hit !== null) {
          const pm2 = pairMeta[hit.otherPairId];
          const g1 = pm.canon2.gammaModOrd;
          const g2 = gammaFromRotSign(hit.otherThirdAndRot);
          const terms = [];
          const rhsObj = { rhs: 0n };
          accumulateBasisTerm(pm.u, g1, terms, rhsObj);
          accumulateBasisTerm(pm.v, (g1 * orientMul[pm.m1]) % n, terms, rhsObj);
          accumulateBasisTerm(pm2.u, modPosBig(-g2, n), terms, rhsObj);
          accumulateBasisTerm(pm2.v, modPosBig(-(g2 * orientMul[pm2.m1]), n), terms, rhsObj);
          relations.push({
            terms,
            rhs: rhsObj.rhs,
            kind: 'S4_collision',
            s4Coords: [
              basisPoints[pm.u].x,
              orientPoint(basisPoints[pm.v], pm.m1).x,
              basisPoints[pm2.u].x,
              orientPoint(basisPoints[pm2.v], pm2.m1).x
            ]
          });
          semaevS4Count++;
        }
      }

      const solveRes = solveSparseSemaevLinearSystemModN(relations, numCols, targetKeyCol, n);
      return {
        ...solveRes,
        relationsHarvested: relations.length,
        semaevS3DirectCount,
        semaevS4Count,
        semaevS6Count,
        totalBlastedOps,
        gpuMs: 0,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        relationsSample: relations.slice(0, 4)
      };
    }

    // Depth `m = 3`: Blast `Q_pair + e_{m2}(P_w)` (`w > v`) into `log H_i` Pinhole Terrace (`S_4` direct + `S_6` collisions)!
    const totalThirds = M * F;
    const estSurviving3Sums = Math.ceil(
      ((F * F * M * (M - 1) * (M - 2)) / 6.0) * terraceSelectivitySigma
    );
    const tableCap = Math.min(1 << 24, Math.max(4096, estSurviving3Sums * 2));
    const table = new FlatSemaevPinholeTable(tableCap);
    const seenTupleKeys = new Set();
    const targetRelationsStop = Math.ceil(numCols * 1.25) + 12;

    const record3SumHit = (xCanonBig, pairId, thirdAndRot) => {
      const tIdx = thirdAndRot >>> 4;
      const rotSign = thirdAndRot & 0xf;
      const pm = pairMeta[pairId];
      const w = Math.floor(tIdx / F);
      const m2 = tIdx % F;

      if (rotSign === 15) {
        // Exact cancellation to infinity: `P_u + e_{m1}(P_v) + e_{m2}(P_w) = O`!
        const tKey = `3:${pm.u},${pm.v},${w}`;
        if (!seenTupleKeys.has(tKey)) {
          seenTupleKeys.add(tKey);
          const terms = [];
          const rhsObj = { rhs: 0n };
          accumulateBasisTerm(pm.u, 1n, terms, rhsObj);
          accumulateBasisTerm(pm.v, orientMul[pm.m1], terms, rhsObj);
          accumulateBasisTerm(w, orientMul[m2], terms, rhsObj);
          relations.push({ terms, rhs: rhsObj.rhs, kind: 'S3_direct' });
          semaevS3DirectCount++;
        }
        return;
      }

      // 1. Check direct unwrapped pinhole hit on `F_B` (`S_4`: 3-sum lands on 1 factor-base point!)
      const fbHit = factorBase.xToIndex.get(xCanonBig);
      if (fbHit !== undefined) {
        const s4Key = `4:${[pm.u, pm.v, w, fbHit].sort((a, b) => a - b).join(',')}`;
        if (!seenTupleKeys.has(s4Key)) {
          seenTupleKeys.add(s4Key);
          const g1 = gammaFromRotSign(rotSign);
          const terms = [];
          const rhsObj = { rhs: 0n };
          accumulateBasisTerm(pm.u, g1, terms, rhsObj);
          accumulateBasisTerm(pm.v, (g1 * orientMul[pm.m1]) % n, terms, rhsObj);
          accumulateBasisTerm(w, (g1 * orientMul[m2]) % n, terms, rhsObj);
          terms.push([fbHit, n - 1n]);
          relations.push({ terms, rhs: rhsObj.rhs, kind: 'S4_direct' });
          semaevS4Count++;
        }
      }

      // 2. Check `FlatSemaevPinholeTable` for 3-sum + 3-sum `S_6` hole-filling collision!
      const lo = Number(xCanonBig & 0xffffffffn);
      const mid = Number((xCanonBig >> 32n) & 0xffffffffn);
      const hi = Number((xCanonBig >> 64n) & 0xffffffffn);
      const hit = table.probeOrInsert(lo, mid, hi, pairId, thirdAndRot);
      if (hit !== null) {
        const pm2 = pairMeta[hit.otherPairId];
        const tIdx2 = hit.otherThirdAndRot >>> 4;
        const rot2 = hit.otherThirdAndRot & 0xf;
        const w2 = Math.floor(tIdx2 / F);
        const m2b = tIdx2 % F;

        const sixArr = [pm.u, pm.v, w, pm2.u, pm2.v, w2];
        sixArr.sort((a, b) => a - b);
        const s6Key = `6:${sixArr[0]},${sixArr[1]},${sixArr[2]},${sixArr[3]},${sixArr[4]},${sixArr[5]}`;
        if (seenTupleKeys.has(s6Key)) return;
        seenTupleKeys.add(s6Key);

        const g1 = gammaFromRotSign(rotSign);
        const g2 = gammaFromRotSign(rot2);
        const negG2 = modPosBig(-g2, n);

        const terms = [];
        const rhsObj = { rhs: 0n };
        accumulateBasisTerm(pm.u, g1, terms, rhsObj);
        accumulateBasisTerm(pm.v, (g1 * orientMul[pm.m1]) % n, terms, rhsObj);
        accumulateBasisTerm(w, (g1 * orientMul[m2]) % n, terms, rhsObj);

        accumulateBasisTerm(pm2.u, negG2, terms, rhsObj);
        accumulateBasisTerm(pm2.v, (negG2 * orientMul[pm2.m1]) % n, terms, rhsObj);
        accumulateBasisTerm(w2, (negG2 * orientMul[m2b]) % n, terms, rhsObj);

        relations.push({ terms, rhs: rhsObj.rhs, kind: 'S6_collision' });
        semaevS6Count++;
      }
    };

    const useGPU = Boolean(this.device) && !forceCPU && pairMeta.length >= 64;

    if (!useGPU) {
      // Fast 64-way CPU Montgomery batch-inverted fallback
      const thirdPts = new Array(totalThirds);
      for (let w = 0; w < M; w++) {
        for (let m2 = 0; m2 < F; m2++) {
          thirdPts[w * F + m2] = orientPoint(basisPoints[w], m2);
        }
      }

      for (let pId = 0; pId < pairMeta.length; pId++) {
        if (relations.length >= targetRelationsStop && pId % 64 === 0) {
          const trySolve = solveSparseSemaevLinearSystemModN(relations, numCols, targetKeyCol, n);
          if (trySolve.solved && ec.scalarMulModP(trySolve.secretK, G).x === Q.x) {
            return {
              ...trySolve,
              relationsHarvested: relations.length,
              semaevS3DirectCount,
              semaevS4Count,
              semaevS6Count,
              totalBlastedOps,
              gpuMs: 0,
              elapsedMs: Number((performance.now() - t0).toFixed(2)),
              relationsSample: relations.slice(0, 4)
            };
          }
        }

        const pm = pairMeta[pId];
        const startT = (pm.v + 1) * F;
        for (let tBase = startT; tBase < totalThirds; tBase += BATCH_CPU) {
          const cnt = Math.min(BATCH_CPU, totalThirds - tBase);
          let acc = 1n;
          const special = new Uint8Array(cnt);
          for (let k = 0; k < cnt; k++) {
            const tp = thirdPts[tBase + k];
            if (pm.qx === tp.x) {
              special[k] = 1;
              dxBuf[k] = 1n;
            } else {
              special[k] = 0;
              dxBuf[k] = tp.x >= pm.qx ? tp.x - pm.qx : tp.x + p - pm.qx;
            }
            prefBuf[k] = acc;
            acc = (acc * dxBuf[k]) % p;
          }
          let invAcc = modInvBig(acc, p);
          for (let k = cnt - 1; k >= 0; k--) {
            const tIdx = tBase + k;
            const tp = thirdPts[tIdx];
            totalBlastedOps++;
            let sumPt;
            if (special[k]) {
              sumPt = ec.addModP({ infinity: false, x: pm.qx, y: pm.qy }, tp);
            } else {
              const invDx = (invAcc * prefBuf[k]) % p;
              invAcc = (invAcc * dxBuf[k]) % p;
              const dy = tp.y >= pm.qy ? tp.y - pm.qy : tp.y + p - pm.qy;
              const lam = (dy * invDx) % p;
              let nx = (lam * lam - pm.qx - tp.x) % p;
              if (nx < 0n) nx += p;
              let ny = (lam * (pm.qx - nx) - pm.qy) % p;
              if (ny < 0n) ny += p;
              sumPt = { infinity: false, x: nx, y: ny };
            }

            if (sumPt.infinity) {
              record3SumHit(0n, pId, (tIdx << 4) | 15);
            } else {
              const cu = canonicalizeUnwrappedPointOrbit(sumPt, p, n, glv6);
              if (cu.xCanon <= terraceMaxX) {
                record3SumHit(cu.xCanon, pId, (tIdx << 4) | cu.rotSign);
              }
            }
          }
        }
      }
    } else {
      // Metal WebGPU 8-way Montgomery Batch-Inverted Semaev 3-Sum Blaster!
      const fieldBits = p.toString(2).length;
      const L = Math.max(2, Math.ceil((fieldBits + 1) / 32));
      const B = 8;
      const enableGlv6 = F === 6;
      const { bgl, pipeline } = this.getOrCompilePipeline(L, B, enableGlv6);

      const R = (1n << BigInt(32 * L)) % p;
      const toMont = (v) => (modPosBig(v, p) * R) % p;
      const pInv32 = montInv32(p);

      // Pack `BlastConsts` (`7 * L` u32s)
      const constWords = new Uint32Array(7 * L);
      const putConst = (slot, val) => constWords.set(bigToLimbs(val, L), slot * L);
      putConst(0, p);
      putConst(1, toMont(ec.aBig));
      putConst(2, R);
      putConst(3, toMont(3n));
      putConst(4, p - 2n);
      putConst(5, enableGlv6 ? glv6.beta : 1n);
      putConst(6, terraceMaxX);

      // Pack `thirds` (`totalThirds * 2 * L` u32s)
      const thirdWords = new Uint32Array(totalThirds * 2 * L);
      for (let w = 0; w < M; w++) {
        for (let m2 = 0; m2 < F; m2++) {
          const tp = orientPoint(basisPoints[w], m2);
          const off = (w * F + m2) * 2 * L;
          thirdWords.set(bigToLimbs(toMont(tp.x), L), off);
          thirdWords.set(bigToLimbs(toMont(tp.y), L), off + L);
        }
      }

      // Pack `pairs` (`pairWordsStride = 2*L + 2` u32s per pair)
      const pairStride = 2 * L + 2;
      const numPairs = pairMeta.length;
      const pairWords = new Uint32Array(numPairs * pairStride);
      const pairOpsCount = new Uint32Array(numPairs);
      for (let pId = 0; pId < numPairs; pId++) {
        const pm = pairMeta[pId];
        const off = pId * pairStride;
        pairWords.set(bigToLimbs(toMont(pm.qx), L), off);
        pairWords.set(bigToLimbs(toMont(pm.qy), L), off + L);
        const startT = (pm.v + 1) * F;
        pairWords[off + 2 * L] = startT;
        pairWords[off + 2 * L + 1] = pId;
        pairOpsCount[pId] = totalThirds - startT;
      }

      const maxHitsPerWave = 262_144;
      const hitStride = L + 2;
      const dev = this.device;

      const paramBuf = dev.createBuffer({
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
      });
      const constBuf = dev.createBuffer({
        size: constWords.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      const pairBuf = dev.createBuffer({
        size: pairWords.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      const thirdBuf = dev.createBuffer({
        size: thirdWords.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      const hitCountBuf = dev.createBuffer({
        size: 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
      });
      const hitBuf = dev.createBuffer({
        size: maxHitsPerWave * hitStride * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
      });
      const stageCountBuf = dev.createBuffer({
        size: 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
      });
      const stageHitBuf = dev.createBuffer({
        size: maxHitsPerWave * hitStride * 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
      });

      dev.queue.writeBuffer(constBuf, 0, constWords);
      dev.queue.writeBuffer(pairBuf, 0, pairWords);
      dev.queue.writeBuffer(thirdBuf, 0, thirdWords);

      const bg = dev.createBindGroup({
        layout: bgl,
        entries: [
          { binding: 0, resource: { buffer: paramBuf } },
          { binding: 1, resource: { buffer: constBuf } },
          { binding: 2, resource: { buffer: pairBuf } },
          { binding: 3, resource: { buffer: thirdBuf } },
          { binding: 4, resource: { buffer: hitCountBuf } },
          { binding: 5, resource: { buffer: hitBuf } }
        ]
      });

      // Choose wave size so hits per wave stay safely below `maxHitsPerWave` and each dispatch takes < 25 ms
      const avgThirdsPerPair = Math.max(8, (M * F) / 3);
      const estHitsPerPair = Math.max(0.25, avgThirdsPerPair * terraceSelectivitySigma);
      const maxPairsForHitCap = Math.max(256, Math.floor((maxHitsPerWave * 0.65) / estHitsPerPair));
      const pairsPerWave = Math.min(numPairs, Math.min(16_384, maxPairsForHitCap));

      const zeroU32 = new Uint32Array([0]);

      try {
        for (let offset = 0; offset < numPairs; offset += pairsPerWave) {
          const count = Math.min(pairsPerWave, numPairs - offset);
          for (let i = offset; i < offset + count; i++) {
            totalBlastedOps += pairOpsCount[i];
          }

          const pArr = new Uint32Array([pInv32, offset, count, totalThirds, maxHitsPerWave, 0, 0, 0]);
          dev.queue.writeBuffer(paramBuf, 0, pArr);
          dev.queue.writeBuffer(hitCountBuf, 0, zeroU32);

          const tGpu0 = performance.now();
          const enc = dev.createCommandEncoder();
          const pass = enc.beginComputePass();
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bg);
          pass.dispatchWorkgroups(Math.ceil(count / 64));
          pass.end();
          enc.copyBufferToBuffer(hitCountBuf, 0, stageCountBuf, 0, 4);
          dev.queue.submit([enc.finish()]);

          await stageCountBuf.mapAsync(GPUMapMode.READ);
          const rawHits = new Uint32Array(stageCountBuf.getMappedRange())[0];
          stageCountBuf.unmap();
          gpuMs += performance.now() - tGpu0;

          const clampedHits = Math.min(rawHits, maxHitsPerWave);
          if (clampedHits > 0) {
            const copyBytes = clampedHits * hitStride * 4;
            const enc2 = dev.createCommandEncoder();
            enc2.copyBufferToBuffer(hitBuf, 0, stageHitBuf, 0, copyBytes);
            dev.queue.submit([enc2.finish()]);

            await stageHitBuf.mapAsync(GPUMapMode.READ, 0, copyBytes);
            const hitData = new Uint32Array(stageHitBuf.getMappedRange(0, copyBytes));
            for (let h = 0; h < clampedHits; h++) {
              const baseIdx = h * hitStride;
              let xBig = 0n;
              for (let l = L - 1; l >= 0; l--) {
                xBig = (xBig << 32n) | BigInt(hitData[baseIdx + l]);
              }
              const pId = hitData[baseIdx + L];
              const tRot = hitData[baseIdx + L + 1];
              record3SumHit(xBig, pId, tRot);
            }
            stageHitBuf.unmap();
          }

          // Early exit as soon as supercritical curve smoothness collapses the key!
          if (relations.length >= targetRelationsStop) {
            const trySolve = solveSparseSemaevLinearSystemModN(relations, numCols, targetKeyCol, n);
            if (trySolve.solved) {
              const checkPt = ec.scalarMulModP(trySolve.secretK, G);
              if (!checkPt.infinity && checkPt.x === Q.x && checkPt.y === Q.y) {
                return {
                  ...trySolve,
                  relationsHarvested: relations.length,
                  semaevS3DirectCount,
                  semaevS4Count,
                  semaevS6Count,
                  totalBlastedOps,
                  gpuMs: Number(gpuMs.toFixed(2)),
                  elapsedMs: Number((performance.now() - t0).toFixed(2)),
                  relationsSample: relations.slice(0, 4)
                };
              }
            }
          }
        }
      } finally {
        paramBuf.destroy();
        constBuf.destroy();
        pairBuf.destroy();
        thirdBuf.destroy();
        hitCountBuf.destroy();
        hitBuf.destroy();
        stageCountBuf.destroy();
        stageHitBuf.destroy();
      }
    }

    const solveRes = solveSparseSemaevLinearSystemModN(relations, numCols, targetKeyCol, n);
    return {
      ...solveRes,
      relationsHarvested: relations.length,
      semaevS3DirectCount,
      semaevS4Count,
      semaevS6Count,
      totalBlastedOps,
      gpuMs: Number(gpuMs.toFixed(2)),
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      relationsSample: relations.slice(0, 4)
    };
  }

  /**
   * End-to-End Closed-Loop Self-Scaling Pure Zero-Hint-Bit ECC Private-Key Solver via Semaev
   * Curve-Smoothing ("Ice-Chunk Blasting" / "Hole-Filling") + Base-H_i (`log H_i`) Auto-Escalation:
   *   - Zero hint bits, zero corridor hints, optional blind `generatorOrder: null` Hasse auto-discovery.
   *   - Probes curve smoothness at `(H_B, m)`; if not smooth enough, blasts deeper `m -> 3` (down to
   *     `log H_i`), and if STILL not smooth enough at `log H_i`, escalates scale `H_B -> H_B*`!
   */
  async crackPureZeroHintKeyGPU({
    a,
    b,
    p,
    G,
    Q,
    generatorOrder = null,
    initialLogHiScale = null,
    initialBlastingDepthM = null,
    anchorCountJ = 10,
    maxEscalationRounds = 6,
    maxHashTableEntries = 8_000_000,
    forceCPU = false
  }) {
    const tStart = performance.now();
    const pBig = BigInt(p);
    const ec = new EllipticCurveBidirectionalGTower(BigInt(a), BigInt(b), pBig);

    if (Q.infinity) {
      return { verified: true, privateKey: 0n, totalOps: 0, elapsedMs: 0, escalationTrace: [] };
    }

    const ordBig =
      generatorOrder !== null ? BigInt(generatorOrder) : discoverCurveGeneratorOrderHasse(ec, G);
    const orderDiscoveryMs = performance.now() - tStart;

    const glv6 = detectEisensteinGLV6(ec, G, Q, ordBig);
    const symmetryFold = glv6 && glv6.enabled ? 6 : 2;
    const orderBits = ordBig.toString(2).length;

    const optPrescription = computeOptimalSemaevScaleForBits(orderBits, {
      blastingDepthM: 3,
      symmetryFold,
      targetClosureRatio: 1.7,
      maxHashTableEntries,
      anchorCountJ
    });

    let curDepthM = initialBlastingDepthM !== null ? Number(initialBlastingDepthM) : 3;
    let curLogHiScale =
      initialLogHiScale !== null ? Number(initialLogHiScale) : optPrescription.optimalLogHiScale;

    const escalationTrace = [];
    let cumulativeBlastedOps = 0;
    let cumulativeGpuMs = 0;

    for (let round = 0; round < maxEscalationRounds; round++) {
      const targetMaxX = BigInt(Math.max(8, Math.round(baseHiExp(curLogHiScale))));
      const targetK = Math.max(4, Math.round(Number(targetMaxX) / 2.05));
      const fb = buildUnwrappedPinholeFactorBase(ec, ordBig, {
        targetSizeK: targetK,
        maxXBound: targetMaxX * 2n + 32n,
        glv6
      });

      const smoothnessReport = analyzeCurveSmoothnessAndScaleDeficit({
        ec,
        G,
        Q,
        ordBig,
        glv6,
        factorBase: fb,
        blastingDepthM: curDepthM,
        anchorCountJ,
        targetClosureRatio: 1.35,
        maxHashTableEntries
      });

      if (smoothnessReport.diagnosis === 'NOT_BLASTED_ENOUGH') {
        escalationTrace.push({
          round,
          actionTaken: smoothnessReport.recommendedAction,
          diagnosis: smoothnessReport.diagnosis,
          blastingDepthM: curDepthM,
          scaleLogHi: smoothnessReport.scaleLogHi,
          factorBaseSizeK: fb.sizeK,
          closureRatioSigma: smoothnessReport.activeClosureRatioSigma,
          blastedOps: 0
        });
        curDepthM = smoothnessReport.recommendedNextDepthM;
        continue;
      }

      if (smoothnessReport.diagnosis === 'SCALE_TOO_LOW_AT_LOG_HI_FLOOR') {
        escalationTrace.push({
          round,
          actionTaken: smoothnessReport.recommendedAction,
          diagnosis: smoothnessReport.diagnosis,
          blastingDepthM: curDepthM,
          scaleLogHi: smoothnessReport.scaleLogHi,
          factorBaseSizeK: fb.sizeK,
          closureRatioSigma: smoothnessReport.activeClosureRatioSigma,
          meanDeltaLogHi: smoothnessReport.empiricalCascadeProbe.meanDeltaLogHi,
          blastedOps: 0
        });
        curLogHiScale = smoothnessReport.recommendedNextLogHiScale;
        continue;
      }

      // Curve is diagnosed `SMOOTH_SUPERCRITICAL_READY`: compute terrace selectivity & blast!
      const M = fb.sizeK + anchorCountJ;
      const estSums =
        curDepthM === 2
          ? (symmetryFold * M * (M - 1)) / 2.0
          : (symmetryFold * symmetryFold * M * (M - 1) * (M - 2)) / 6.0;
      const maxSigma = curDepthM === 2 ? 0.45 : 0.25;
      const sigma = Math.min(maxSigma, maxHashTableEntries / Math.max(1.0, estSums));

      const blastRes = await this._executeBlastingPass({
        ec,
        G,
        Q,
        ordBig,
        glv6,
        factorBase: fb,
        blastingDepthM: curDepthM,
        anchorCountJ,
        terraceSelectivitySigma: sigma,
        forceCPU
      });

      cumulativeBlastedOps += blastRes.totalBlastedOps;
      cumulativeGpuMs += blastRes.gpuMs;

      const empiricalClosure = Number((blastRes.relationsHarvested / Math.max(1, fb.sizeK + 1)).toFixed(3));
      let verified = false;
      let secretK = null;
      if (blastRes.solved && blastRes.secretK !== null) {
        const check = ec.scalarMulModP(blastRes.secretK, G);
        if (!check.infinity && check.x === Q.x && check.y === Q.y) {
          verified = true;
          secretK = blastRes.secretK;
        }
      }

      escalationTrace.push({
        round,
        actionTaken: verified ? 'SOLVED_PURE_ZERO_HINT_KEY' : 'EMPIRICAL_RANK_DEFICIT_ESCALATE_SCALE',
        diagnosis: smoothnessReport.diagnosis,
        blastingDepthM: curDepthM,
        scaleLogHi: smoothnessReport.scaleLogHi,
        factorBaseSizeK: fb.sizeK,
        maxCoordX: fb.maxCoordX,
        predictedClosureSigma: smoothnessReport.activeClosureRatioSigma,
        empiricalClosureSigma: empiricalClosure,
        relationsHarvested: blastRes.relationsHarvested,
        blastedOps: blastRes.totalBlastedOps,
        linearSolveMs: blastRes.solveMs,
        verified
      });

      if (verified) {
        const totalMs = performance.now() - tStart;
        return {
          verified: true,
          hintBitsUsed: 0,
          method: `semaev_m${curDepthM}_logHi_curve_smoothing`,
          privateKey: secretK,
          discoveredOrder: ordBig,
          orderDiscoveryMs: Number(orderDiscoveryMs.toFixed(2)),
          fieldBits: pBig.toString(2).length,
          orderBits,
          symmetryFold,
          finalBlastingDepthM: curDepthM,
          finalScaleLogHi: smoothnessReport.scaleLogHi,
          finalFactorBaseSizeK: fb.sizeK,
          finalMaxCoordX: fb.maxCoordX,
          terraceSelectivitySigma: Number(sigma.toFixed(6)),
          relationsHarvested: blastRes.relationsHarvested,
          semaevS3DirectCount: blastRes.semaevS3DirectCount,
          semaevS4Count: blastRes.semaevS4Count,
          semaevS6Count: blastRes.semaevS6Count,
          empiricalClosureSigma: empiricalClosure,
          linearSolveMs: blastRes.solveMs,
          singletonPruned: blastRes.singletonPruned,
          weight2Merged: blastRes.weight2Merged,
          totalBlastedOps: cumulativeBlastedOps,
          gpuMs: Number(cumulativeGpuMs.toFixed(2)),
          mptsPerSec:
            cumulativeGpuMs > 0.5
              ? Number((cumulativeBlastedOps / (cumulativeGpuMs * 1000.0)).toFixed(2))
              : null,
          elapsedMs: Number(totalMs.toFixed(2)),
          smoothnessReport,
          escalationTrace
        };
      }

      // Rare rank shortfall: bump `curLogHiScale` by +0.28 (~32% wider factor base) and re-blast!
      curDepthM = 3;
      curLogHiScale += 0.28;
    }

    throw new Error(
      `GoldenSemaevCurveSmoothingCrackerWebGPU failed to reach supercritical smoothness within ${maxEscalationRounds} rounds`
    );
  }
}
