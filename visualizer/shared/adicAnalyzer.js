import { NumerakMathAPI } from '../../math_api.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';

const sharedMathAPI = new NumerakMathAPI(null, { limbCount: 8, fpBits: 128 });

export const PRIME_BASES = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29,
  31, 37, 41, 43, 47, 53, 59, 61, 67, 71,
  73, 79, 83, 89, 97, 101, 109, 131, 139, 233
];

export const FK_INDICES = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

const fibCache = new Map([[0, 0n], [1, 1n], [2, 1n]]);
const lucasCache = new Map([[0, 2n], [1, 1n]]);

export function fibBig(n) {
  const idx = Number(n);
  if (idx === 0) return 0n;
  const absIdx = Math.abs(idx);
  if (!fibCache.has(absIdx)) {
    let a = 0n;
    let b = 1n;
    for (let i = 1; i < absIdx; i++) {
      const c = a + b;
      a = b;
      b = c;
      if (!fibCache.has(i + 1)) fibCache.set(i + 1, b);
    }
  }
  const val = fibCache.get(absIdx);
  if (idx < 0 && absIdx % 2 === 0) return -val;
  return val;
}

export function lucasBig(n) {
  const idx = Number(n);
  if (idx === 0) return 2n;
  const absIdx = Math.abs(idx);
  if (!lucasCache.has(absIdx)) {
    let a = 2n;
    let b = 1n;
    for (let i = 1; i < absIdx; i++) {
      const c = a + b;
      a = b;
      b = c;
      if (!lucasCache.has(i + 1)) lucasCache.set(i + 1, b);
    }
  }
  const val = lucasCache.get(absIdx);
  if (idx < 0 && absIdx % 2 === 1) return -val;
  return val;
}

export function gcdBig(a, b) {
  return sharedMathAPI._gcdBigInt(a, b);
}

/**
 * Legendre symbol (5 / p) for prime p:
 *  +1: 5 is a quadratic residue mod p (p = +-1 mod 5) -> phi splits in Z_p
 *  -1: 5 is a quadratic non-residue mod p (p = +-2 mod 5, or p=2) -> inert in Z_p[phi]
 *   0: p = 5 -> ramified
 */
export function legendreFive(p) {
  const pb = BigInt(p);
  if (pb === 5n) return 0;
  if (pb === 2n) return -1;
  const r = pb % 5n;
  return (r === 1n || r === 4n) ? 1 : -1;
}

export function formatPrimeFactorization(n) {
  const val = BigInt(n);
  if (val <= 1n) return val.toString();
  const fMap = sharedMathAPI._factorBigInt(val);
  const parts = [];
  for (const [prime, exp] of fMap.entries()) {
    parts.push(exp > 1n ? `${prime}^${exp}` : `${prime}`);
  }
  return parts.join(' · ');
}

const primeMetaCache = new Map();
const fkMetaCache = new Map();
const henselLiftCache = new Map();
const unitCycleLenCache = new Map();

export function describePrimeBase(p) {
  const key = Number(p);
  if (primeMetaCache.has(key)) return primeMetaCache.get(key);
  const pb = BigInt(p);
  const leg = legendreFive(pb);
  const pisano = sharedMathAPI.pisanoPeriod(pb);
  const fkIdx = sharedMathAPI._detectFibonacciIndex(pb);
  const res = {
    p: Number(pb),
    baseBig: pb,
    pisano: Number(pisano),
    legendre5: leg,
    regime: leg === 1 ? 'Split (+1)' : leg === 0 ? 'Ramified (0)' : 'Inert (-1)',
    fibIndex: fkIdx !== null ? Number(fkIdx) : null
  };
  primeMetaCache.set(key, res);
  return res;
}

export function describeFkBase(k) {
  const key = Number(k);
  if (fkMetaCache.has(key)) return fkMetaCache.get(key);
  const kb = BigInt(k);
  const fkVal = fibBig(Number(kb));
  const pisano = sharedMathAPI.pisanoPeriod(fkVal, kb, 1);
  const isPrime = sharedMathAPI._isProbablePrime(fkVal);
  const fMap = sharedMathAPI._factorBigInt(fkVal);
  let canLiftPhi = true;
  for (const [q, exp] of fMap.entries()) {
    if (q === 2n || q === 5n || legendreFive(q) !== 1) {
      canLiftPhi = false;
      break;
    }
    void exp;
  }
  const res = {
    k: Number(kb),
    baseBig: fkVal,
    pisano: Number(pisano),
    isPrime,
    factorStr: formatPrimeFactorization(fkVal),
    canLiftPhi
  };
  fkMetaCache.set(key, res);
  return res;
}

/**
 * Exact modular square root of a mod p (odd prime p) using Tonelli-Shanks.
 * Returns smaller root in [1, (p-1)/2], or null if non-residue.
 */
function sqrtModPrime(aIn, p) {
  const a = ((aIn % p) + p) % p;
  if (a === 0n) return 0n;
  if (p === 2n) return a;
  if (sharedMathAPI.modPow(a, (p - 1n) / 2n, p) !== 1n) return null;

  if (p % 4n === 3n) {
    const r = sharedMathAPI.modPow(a, (p + 1n) / 4n, p);
    return r <= p - r ? r : p - r;
  }

  let q = p - 1n;
  let s = 0n;
  while ((q & 1n) === 0n) {
    q >>= 1n;
    s++;
  }
  let z = 2n;
  while (sharedMathAPI.modPow(z, (p - 1n) / 2n, p) !== p - 1n) {
    z++;
  }
  let m = s;
  let c = sharedMathAPI.modPow(z, q, p);
  let t = sharedMathAPI.modPow(a, q, p);
  let r = sharedMathAPI.modPow(a, (q + 1n) / 2n, p);

  while (t !== 1n) {
    let i = 1n;
    let temp = (t * t) % p;
    while (temp !== 1n) {
      temp = (temp * temp) % p;
      i++;
    }
    const b = sharedMathAPI.modPow(c, 1n << (m - i - 1n), p);
    m = i;
    c = (b * b) % p;
    t = (t * c) % p;
    r = (r * b) % p;
  }
  return r <= p - r ? r : p - r;
}

/**
 * Hensel-Newton + CRT lift of phi = (1 + sqrt(5))/2 modulo base^numDigits.
 * Succeeds iff every prime factor q of base is odd, != 5, and satisfies (5/q) = +1.
 */
export function henselLiftPhiMod(base, numDigits) {
  const cacheKey = `${base}:${numDigits}`;
  if (henselLiftCache.has(cacheKey)) return henselLiftCache.get(cacheKey);
  const B = BigInt(base);
  const D = BigInt(numDigits);
  const targetMod = B ** D;
  const fMap = sharedMathAPI._factorBigInt(B);

  let crtResidue = 0n;
  let crtMod = 1n;

  for (const [q, bExp] of fMap.entries()) {
    const totalExp = bExp * D;
    const qPow = q ** totalExp;
    if (q === 2n) {
      const fail = { exists: false, reason: 'Ramified/inert at 2 (x² - x - 1 irreducible mod 2)' };
      henselLiftCache.set(cacheKey, fail);
      return fail;
    }
    if (q === 5n && totalExp >= 2n) {
      const fail = { exists: false, reason: 'Ramified at 5 (sqrt(5) not in Z_5)' };
      henselLiftCache.set(cacheKey, fail);
      return fail;
    }
    if (q === 5n && totalExp === 1n) {
      // mod 5: x^2 - x - 1 = (x - 3)^2 mod 5 -> x = 3
      const phiMod5 = 3n;
      crtResidue = combineCRT(crtResidue, crtMod, phiMod5, 5n);
      crtMod *= 5n;
      continue;
    }

    const r0 = sqrtModPrime(5n, q);
    if (r0 === null) {
      const fail = { exists: false, reason: `Inert at prime ${q}: Legendre (5/${q}) = -1` };
      henselLiftCache.set(cacheKey, fail);
      return fail;
    }

    // Newton lift s^2 - 5 = 0 up to q^totalExp
    let curMod = q;
    let s = r0;
    while (curMod < qPow) {
      const nextMod = curMod * curMod > qPow ? qPow : curMod * curMod;
      const inv2s = sharedMathAPI.modInverse((2n * s) % nextMod, nextMod);
      const diff = (((s * s - 5n) % nextMod) + nextMod) % nextMod;
      s = (((s - diff * inv2s) % nextMod) + nextMod) % nextMod;
      curMod = nextMod;
    }

    const inv2 = sharedMathAPI.modInverse(2n, qPow);
    const phiBranch = (((1n + s) % qPow) * inv2) % qPow;
    crtResidue = combineCRT(crtResidue, crtMod, phiBranch, qPow);
    crtMod *= qPow;
  }

  const ok = { exists: true, phiResidue: crtResidue % targetMod, modulus: targetMod };
  henselLiftCache.set(cacheKey, ok);
  return ok;
}

function combineCRT(r1, m1, r2, m2) {
  if (m1 === 1n) return ((r2 % m2) + m2) % m2;
  const invM1 = sharedMathAPI.modInverse(m1, m2);
  const diff = (((r2 - r1) % m2) + m2) % m2;
  const k = (diff * invM1) % m2;
  return (r1 + m1 * k) % (m1 * m2);
}

/**
 * Decomposes reduced denominator b into b = bParallel * bPerp
 * where every prime dividing bParallel divides B, and gcd(bPerp, B) = 1.
 */
export function factorDenominatorAgainstBase(numIn, denIn, baseIn) {
  const B = BigInt(baseIn);
  let num = BigInt(numIn);
  let den = BigInt(denIn);
  if (den === 0n) throw new Error('Denominator cannot be zero');
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  if (num === 0n) {
    return {
      numReduced: 0n,
      denReduced: 1n,
      bParallel: 1n,
      bPerp: 1n,
      pureBasePoleExp: 0,
      isPartialZeroDivisor: false
    };
  }

  const g0 = gcdBig(num < 0n ? -num : num, den);
  const a1 = num / g0;
  const b1 = den / g0;

  let bPerp = b1;
  let bParallel = 1n;
  while (true) {
    const g = gcdBig(bPerp, B);
    if (g === 1n) break;
    bPerp /= g;
    bParallel *= g;
  }

  // Check if bParallel is an exact pure power B^e (Laurent pole) vs composite partial factor
  let pureBasePoleExp = null;
  if (bParallel === 1n) {
    pureBasePoleExp = 0;
  } else {
    let tmp = bParallel;
    let e = 0;
    while (tmp > 1n && tmp % B === 0n) {
      tmp /= B;
      e++;
    }
    if (tmp === 1n) pureBasePoleExp = e;
  }

  return {
    numReduced: a1,
    denReduced: b1,
    bParallel,
    bPerp,
    pureBasePoleExp,
    isPartialZeroDivisor: bParallel > 1n && pureBasePoleExp === null
  };
}

/**
 * Exact Hensel long-division cycle detector for coprime ratio a / bPerp in base B.
 * Finds exact pre-period and period length L (up to maxScanSteps).
 */
export function detectAdicCycle(aIn, bPerpIn, baseIn, maxScanSteps = 512) {
  const B = BigInt(baseIn);
  const a = BigInt(aIn);
  const b = BigInt(bPerpIn);
  if (a === 0n) {
    return { terminates: true, prePeriod: 0, periodLength: 0, cycleDigits: [] };
  }

  const invBMod = sharedMathAPI.modInverse(((b % B) + B) % B, B);
  const seen = new Map();
  const digits = [];
  let r = a;

  for (let step = 0; step < maxScanSteps; step++) {
    if (r === 0n) {
      return {
        terminates: true,
        prePeriod: step,
        periodLength: 0,
        cycleDigits: []
      };
    }
    if (seen.has(r)) {
      const start = seen.get(r);
      const len = step - start;
      return {
        terminates: false,
        prePeriod: start,
        periodLength: len,
        cycleDigits: digits.slice(start, step)
      };
    }
    seen.set(r, step);
    const rMod = ((r % B) + B) % B;
    const d = (rMod * invBMod) % B;
    digits.push(Number(d));
    r = (r - d * b) / B;
  }

  return {
    terminates: false,
    prePeriod: null,
    periodLength: null,
    exceededScan: true,
    cycleDigits: []
  };
}

/**
 * Evaluates a probe in either p-adic (fkIndex = null) or F_k-adic (fkIndex = k) space
 * using NumerakMathAPI + Factor-and-Project + Hensel lifting for Q(sqrt(5)).
 */
export function analyzeAdicExpansion(probe, baseVal, fkIndex = null, numDigits = 16, evalOpts = {}) {
  const B = BigInt(baseVal);
  const D = Number(numDigits);

  // Case 1: Algebraic Q(sqrt(5)) probe with non-zero phi component v != 0
  if (probe.v !== 0n) {
    const lift = henselLiftPhiMod(B, D);
    if (!lift.exists) {
      return {
        available: false,
        reason: lift.reason,
        base: Number(B),
        fkIndex,
        digits: [],
        valuation: null,
        netValuationLabel: '—',
        bParallel: 1n,
        bPerp: probe.d,
        isProjected: false,
        isPartialZeroDivisor: false,
        isAperiodicAlgebraic: true,
        cycle: null
      };
    }

    // Project denominator d against base B, then evaluate (u + v * phiResidue) / dPerp mod B^D
    const decomp = factorDenominatorAgainstBase(1n, probe.d, B);
    const mod = B ** BigInt(D);
    const numEval = (((probe.u + probe.v * lift.phiResidue) % mod) + mod) % mod;
    const invDPerp = sharedMathAPI.modInverse(decomp.bPerp, mod);
    const residue = (numEval * invDPerp) % mod;

    const digits = [];
    let tmp = residue;
    let trailingZeros = 0;
    let counting = true;
    for (let i = 0; i < D; i++) {
      const dg = Number(tmp % B);
      digits.push(dg);
      if (counting) {
        if (dg === 0) trailingZeros++;
        else counting = false;
      }
      tmp /= B;
    }

    const netValLabel = decomp.bParallel === 1n
      ? `${trailingZeros}`
      : decomp.pureBasePoleExp !== null
        ? `${trailingZeros - decomp.pureBasePoleExp}`
        : `${trailingZeros} (pole 1/${decomp.bParallel})`;

    return {
      available: true,
      base: Number(B),
      fkIndex,
      digits,
      residue,
      valuation: trailingZeros,
      netValuationLabel: netValLabel,
      bParallel: decomp.bParallel,
      bPerp: decomp.bPerp,
      pureBasePoleExp: decomp.pureBasePoleExp,
      isProjected: decomp.bParallel > 1n,
      isPartialZeroDivisor: decomp.isPartialZeroDivisor,
      isAperiodicAlgebraic: true,
      cycle: {
        terminates: false,
        prePeriod: null,
        periodLength: null,
        isIrrationalHensel: true,
        cycleDigits: []
      }
    };
  }

  // Case 2: Rational / Integer / Fibonacci / Golden Ladder / Lucas probe (u / d with v = 0)
  const isPureFib =
    (probe.mode === 'fibonacci' || probe.mode === 'golden_ladder') &&
    probe.d === 1n &&
    ((probe.fibIndex !== null && probe.fibIndex >= 0) || Boolean(probe.isSymbolicFib));
  const fibNBig = probe.fibIndexBig !== undefined && probe.fibIndexBig !== null
    ? BigInt(probe.fibIndexBig)
    : (probe.fibIndex !== null && probe.fibIndex !== undefined ? BigInt(probe.fibIndex) : null);

  const decomp = isPureFib
    ? {
        numReduced: fibNBig === 0n ? 0n : (probe.isSymbolicFib ? 1n : probe.u),
        denReduced: 1n,
        bParallel: 1n,
        bPerp: 1n,
        pureBasePoleExp: 0,
        isPartialZeroDivisor: false
      }
    : factorDenominatorAgainstBase(probe.u, probe.d, B);
  const { numReduced, bParallel, bPerp, pureBasePoleExp, isPartialZeroDivisor } = decomp;

  const adicWindow = evalOpts.adicWindow || 'raw';
  let apiResult;
  let zoneInfo = null;

  if (numReduced === 0n) {
    apiResult = {
      digits: new Array(D).fill(0n),
      residue: 0n,
      trailingZeros: D
    };
  } else if (fkIndex !== null && isPureFib) {
    const specArg = probe.ladderSpec ? probe.ladderSpec : fibNBig;
    const zw = sharedMathAPI.gZoneWindow(specArg, BigInt(fkIndex), D, adicWindow);
    apiResult = {
      digits: zw.digits,
      residue: 0n,
      trailingZeros: zw.zeroBoundary
    };
    zoneInfo = {
      mode: zw.zoneMode,
      startDigitIndex: zw.startDigitIndex,
      zeroBoundary: zw.zeroBoundary,
      signatureLength: zw.signatureLength,
      innovationBoundary: zw.innovationBoundary,
      isAsymptoticDelta: zw.isAsymptoticDelta
    };
  } else if (fkIndex !== null) {
    const inputArg = bPerp === 1n ? numReduced : { num: numReduced, den: bPerp };
    apiResult = sharedMathAPI.gAdic(inputArg, BigInt(fkIndex), D);
  } else {
    const inputArg = isPureFib
      ? { zeckendorf: [fibNBig] }
      : (bPerp === 1n ? numReduced : { num: numReduced, den: bPerp });
    apiResult = sharedMathAPI.pAdic(inputArg, B, D, evalOpts);
  }

  const digits = apiResult.digits.map(x => Number(x));
  const posVal = numReduced === 0n ? Infinity : apiResult.trailingZeros;
  let cycle;
  if (numReduced === 0n) {
    cycle = { terminates: true, prePeriod: 0, periodLength: 0, cycleDigits: [] };
  } else if (probe.isSymbolicFib) {
    cycle = { terminates: false, prePeriod: null, periodLength: null, exceededScan: true, cycleDigits: [] };
  } else if (bPerp === 1n && numReduced > 0n) {
    let tmp = numReduced;
    let steps = 0;
    while (tmp > 0n && steps < 512) {
      tmp /= B;
      steps++;
    }
    cycle = tmp === 0n
      ? { terminates: true, prePeriod: steps, periodLength: 0, cycleDigits: [] }
      : { terminates: false, prePeriod: null, periodLength: null, exceededScan: true, cycleDigits: [] };
  } else {
    cycle = detectAdicCycle(numReduced, bPerp, B, 512);
  }

  let netValuationLabel;
  if (numReduced === 0n) {
    netValuationLabel = '∞';
  } else if (bParallel === 1n) {
    netValuationLabel = `${posVal}`;
  } else if (pureBasePoleExp !== null) {
    netValuationLabel = `${posVal - pureBasePoleExp}`;
  } else {
    netValuationLabel = `${posVal} · (1/${bParallel})`;
  }

  return {
    available: true,
    base: Number(B),
    fkIndex,
    digits,
    startDigitIndex: zoneInfo ? zoneInfo.startDigitIndex : 0,
    zoneInfo,
    residue: apiResult.residue,
    valuation: posVal,
    netValuationLabel,
    bParallel,
    bPerp,
    pureBasePoleExp,
    isProjected: bParallel > 1n,
    isPartialZeroDivisor,
    isAperiodicAlgebraic: false,
    cycle
  };
}

/**
 * Exact comparison in Q(sqrt(5)): tests whether (u + v*phi)/d >= rhsInt (where d > 0).
 * Uses (2*(u - rhsInt*d) + v) + v*sqrt(5) >= 0 in pure BigInt arithmetic.
 */
function qPhiGteInt(u, v, d, rhsInt) {
  const uShift = u - BigInt(rhsInt) * d;
  const A = 2n * uShift + v;
  const B = v;
  if (A >= 0n && B >= 0n) return true;
  if (A < 0n && B <= 0n) return false;
  if (A >= 0n && B < 0n) {
    return A * A >= 5n * B * B;
  }
  // A < 0n && B > 0n
  return 5n * B * B >= A * A;
}

/**
 * Exact Canonical Base-Phi (Bergman / Renyi greedy beta-expansion) for alpha = (u + v*phi)/d:
 *   alpha = sign * sum_{e = maxExp}^{-maxFracDigits} c_e * phi^e,  c_e in {0, 1}, c_e * c_{e-1} = 0.
 * Tracks exact algebraic remainders (u_e, v_e) in Q(sqrt(5)) for zero-rounding cycle detection.
 */
export function analyzeBasePhi(probe, maxFracDigits = 28) {
  // Symbolic closed-form Bergman expansion for astrolarge F_N (N > 240):
  // By Binet/Bergman symmetry, F_N = sum_{j>=0} phi^(N - 2 - 4j) + tail = 100010001000..._phi (exact finite!)
  if (probe.isSymbolicFib && probe.fibIndexBig !== null && probe.fibIndexBig !== undefined) {
    const N = BigInt(probe.fibIndexBig);
    const intDigits = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
    const isOddN = (N % 2n) === 1n;
    const fracDigits = isOddN ? [0, 0, 1, 0, 0, 0, 1, 0, 0, 1] : [0, 0, 0, 1, 0, 0, 0, 1];
    const nDisp = N.toString().length > 12 ? `${N.toString().slice(0, 9)}…` : N.toString();
    return {
      sign: 1,
      maxExp: null,
      maxExpLabel: `N−2 (${nDisp})`,
      intDigits,
      fracDigits,
      terminates: true,
      isSymbolicFinite: true,
      fracPrePeriod: 0,
      periodLength: 0,
      formatted: `100010001…(span 2·${nDisp}−3)…${isOddN ? '1001' : '10001'}_φ`
    };
  }

  let u = BigInt(probe.u);
  let v = BigInt(probe.v);
  let d = BigInt(probe.d);
  if (d < 0n) {
    u = -u;
    v = -v;
    d = -d;
  }

  if (u === 0n && v === 0n) {
    return {
      sign: 0,
      maxExp: 0,
      intDigits: [0],
      fracDigits: [],
      terminates: true,
      fracPrePeriod: 0,
      periodLength: 0,
      formatted: '0.0_φ'
    };
  }

  // Reduce (u, v, d) by gcd
  const g = gcdBig(gcdBig(u < 0n ? -u : u, v < 0n ? -v : v), d);
  if (g > 1n) {
    u /= g;
    v /= g;
    d /= g;
  }

  const isNonNeg = qPhiGteInt(u, v, d, 0n);
  const sign = isNonNeg ? 1 : -1;
  if (sign < 0) {
    u = -u;
    v = -v;
  }

  // Normalize beta = alpha * phi^(-maxExp) into [1, phi):
  // Multiply by phi^(-1) = (phi - 1): (u, v) -> (v - u, u)
  // Multiply by phi:                  (u, v) -> (v, u + v)
  let maxExp = 0;
  let bu = u;
  let bv = v;

  // While beta * phi^(-1) >= 1 (i.e. beta >= phi), shift down
  while (qPhiGteInt(bv - bu, bu, d, 1n)) {
    const nextU = bv - bu;
    const nextV = bu;
    bu = nextU;
    bv = nextV;
    maxExp++;
    if (maxExp > 512) break;
  }

  // While beta < 1, shift up by phi
  while (!qPhiGteInt(bu, bv, d, 1n)) {
    const nextU = bv;
    const nextV = bu + bv;
    bu = nextU;
    bv = nextV;
    maxExp--;
    if (maxExp < -512) break;
  }

  const startExp = Math.max(0, maxExp);
  const endExp = -maxFracDigits;
  // If maxExp < 0, we start emitting zeros from exponent 0 down to maxExp + 1.
  // Maintain state at startExp: if maxExp < 0, state at exp=0 is original (u, v).
  let curU = maxExp >= 0 ? bu : u;
  let curV = maxExp >= 0 ? bv : v;

  const intDigits = [];
  const fracDigits = [];
  const fracSeen = new Map();
  let terminates = false;
  let fracPrePeriod = null;
  let periodLength = 0;

  for (let exp = startExp; exp >= endExp; exp--) {
    if (exp < 0) {
      const fracIdx = -1 - exp;
      if (curU === 0n && curV === 0n) {
        terminates = true;
        break;
      }
      const key = `${curU}:${curV}`;
      if (fracSeen.has(key) && periodLength === 0) {
        fracPrePeriod = fracSeen.get(key);
        periodLength = fracIdx - fracPrePeriod;
      } else if (periodLength === 0) {
        fracSeen.set(key, fracIdx);
      }
    }

    const bit = qPhiGteInt(curU, curV, d, 1n) ? 1 : 0;
    const remU = bit === 1 ? curU - d : curU;
    const remV = curV;

    if (exp >= 0) {
      intDigits.push(bit);
    } else {
      fracDigits.push(bit);
    }

    // Advance state for exp - 1: multiply remainder by phi -> (remV, remU + remV)
    curU = remV;
    curV = remU + remV;
  }

  if (curU === 0n && curV === 0n) {
    terminates = true;
  }

  const signStr = sign < 0 ? '-' : '';
  const intStr = intDigits.length > 0 ? intDigits.join('') : '0';
  let fracStr = '0';
  if (fracDigits.length > 0) {
    if (periodLength > 0 && fracPrePeriod !== null) {
      const pre = fracDigits.slice(0, fracPrePeriod).join('');
      const cyc = fracDigits.slice(fracPrePeriod, fracPrePeriod + periodLength).join('');
      fracStr = `${pre}[${cyc}]…`;
    } else {
      fracStr = fracDigits.join('') + (terminates ? '' : '…');
    }
  }

  return {
    sign,
    maxExp,
    intDigits,
    fracDigits,
    terminates,
    fracPrePeriod,
    periodLength,
    formatted: `${signStr}${intStr}.${fracStr}_φ`
  };
}

/**
 * Extracts canonical Zeckendorf (base ordinal sequence) roots for an integer,
 * and marks which ordinals vanish modulo F_k (i.e., pisanoMod(r, k) === 0).
 */
export function analyzeZeckendorfOrdinals(bigVal, fkIndex = 7, probe = null) {
  if (probe && probe.isSymbolicFib && probe.fibIndexBig !== null && probe.fibIndexBig !== undefined) {
    const N = BigInt(probe.fibIndexBig);
    const kBig = BigInt(fkIndex);
    const vanishes = (N % kBig) === 0n;
    const rLabel = N.toString().length > 18 ? `${N.toString().slice(0, 14)}…` : N.toString();
    return {
      sign: 1,
      roots: [rLabel],
      vanishingInFk: vanishes ? [rLabel] : [],
      activeInFk: vanishes ? [] : [rLabel],
      formatted: `F_{${rLabel}}`
    };
  }

  const val = BigInt(bigVal);
  if (val === 0n) {
    return {
      sign: 0,
      roots: [],
      vanishingInFk: [],
      activeInFk: [],
      formatted: '∅ (0)'
    };
  }
  const sign = val < 0n ? -1 : 1;
  const absVal = val < 0n ? -val : val;
  // Cap direct Zeckendorf trial factorization to keep UI instant on huge integers
  if (absVal > (1n << 220n)) {
    return {
      sign,
      roots: [],
      vanishingInFk: [],
      activeInFk: [],
      formatted: `(> 2^220; ${absVal.toString().length} dec digits)`
    };
  }
  const roots = GoldenDorf.factorIntegerToZeckendorf(absVal).slice().sort((a, b) => b - a);
  const kBig = BigInt(fkIndex);
  const vanishingInFk = [];
  const activeInFk = [];
  for (const r of roots) {
    const rem = sharedMathAPI.pisanoMod(BigInt(r), kBig);
    if (rem === 0n) vanishingInFk.push(r);
    else activeInFk.push(r);
  }
  const body = roots.map(r => `F_${r}`).join(' + ');
  return {
    sign,
    roots,
    vanishingInFk,
    activeInFk,
    formatted: sign < 0 ? `-(${body})` : body
  };
}

/**
 * Returns the n-th positive integer (1-indexed) coprime to `baseBig`.
 */
export function nthCoprimeToBase(nIndex, baseBig) {
  const target = Math.max(1, Number(nIndex));
  const B = BigInt(baseBig);
  let count = 0;
  let cand = 0n;
  while (count < target) {
    cand += 1n;
    if (gcdBig(cand, B) === 1n) {
      count++;
    }
  }
  return cand;
}

function formatAstrolargeFibApprox(NBig) {
  const LOG10_PHI = Math.log10((1 + Math.sqrt(5)) / 2);
  const LOG10_SQRT5 = 0.5 * Math.log10(5);
  const nStr = NBig.toString();
  if (nStr.length <= 15) {
    const nNum = Number(NBig);
    const log10Val = nNum * LOG10_PHI - LOG10_SQRT5;
    if (log10Val < 300) {
      return `≈ ${Math.pow(10, log10Val).toPrecision(6)}`;
    }
    const expInt = Math.floor(log10Val);
    const mant = Math.pow(10, log10Val - expInt);
    return `≈ ${mant.toFixed(4)} × 10^${expInt.toLocaleString('en-US')}`;
  }
  const lead = Number(nStr.slice(0, 12));
  const scalePow10 = nStr.length - 12;
  const approxDigitsLead = lead * LOG10_PHI;
  return `≈ 10^(${approxDigitsLead.toExponential(3)} × 10^${scalePow10}) (Symbolic AST)`;
}

/**
 * Constructs a mathematical probe for a given scrub mode and step index.
 * Every probe is represented uniformly as (u + v*phi) / d in Q(sqrt(5)),
 * or symbolically via `isSymbolicFib` + `ladderSpec` for astrolarge Golden numbers.
 */
export function buildProbe(mode, stepVal, params = {}) {
  const s = Number(stepVal);
  const stride = Number(params.stride || 1);
  const fixedNum = BigInt(params.fixedNum ?? 1);
  const fixedDen = BigInt(params.fixedDen ?? 3);
  const ratioAxis = params.ratioAxis || 'den'; // 'den' | 'num' | 'farey'
  const algPreset = params.algPreset || 'phi_powers';
  const fkIndex = Number(params.fkIndex ?? 7);
  const ladderAxis = params.ladderAxis || 'v'; // 'v' | 'u'
  const ladderU = Number(params.ladderU ?? 1);
  const ladderV = Number(params.ladderV ?? 18);

  if (mode === 'golden_ladder') {
    const fk = fibBig(fkIndex);
    const vDepth = ladderAxis === 'v' ? Math.max(1, s) : Math.max(1, ladderV);
    const uCoprime = ladderAxis === 'u'
      ? nthCoprimeToBase(Math.max(1, s), fk)
      : nthCoprimeToBase(Math.max(1, ladderU), fk);
    const NBig = BigInt(fkIndex) * uCoprime * (fk ** BigInt(vDepth - 1));
    const formulaIdx = vDepth === 1
      ? `${fkIndex}·${uCoprime}`
      : `${fkIndex}·${uCoprime}·${fk}^(${vDepth - 1})`;

    if (NBig <= 240n) {
      const nSmall = Number(NBig);
      const fn = fibBig(nSmall);
      return {
        step: s,
        mode,
        label: `F_{${formulaIdx}} = F_${nSmall}`,
        shortLabel: ladderAxis === 'v' ? `v=${vDepth}` : `u=${uCoprime}`,
        u: fn,
        v: 0n,
        d: 1n,
        fibIndex: nSmall,
        fibIndexBig: NBig,
        isSymbolicFib: false,
        ladderSpec: { u: uCoprime, v: vDepth },
        approxReal: Number(fn),
        approxText: null
      };
    }

    return {
      step: s,
      mode,
      label: NBig.toString().length <= 10
        ? `F_{${formulaIdx}} = F_${NBig}`
        : `F_{${formulaIdx}}`,
      shortLabel: ladderAxis === 'v' ? `v=${vDepth}` : `u=${uCoprime}`,
      u: 1n,
      v: 0n,
      d: 1n,
      fibIndex: null,
      fibIndexBig: NBig,
      isSymbolicFib: true,
      ladderSpec: { u: uCoprime, v: vDepth },
      approxReal: Infinity,
      approxText: formatAstrolargeFibApprox(NBig)
    };
  }

  if (mode === 'integer') {
    const x = BigInt(s) * BigInt(stride);
    return {
      step: s,
      mode,
      label: `${x}`,
      shortLabel: `${x}`,
      u: x,
      v: 0n,
      d: 1n,
      fibIndex: null,
      approxReal: Number(x)
    };
  }

  if (mode === 'fibonacci') {
    const n = Math.max(0, s * stride);
    if (n > 240) {
      const NBig = BigInt(n);
      return {
        step: s,
        mode,
        label: `F_${n} (Symbolic)`,
        shortLabel: `F_${n}`,
        u: 1n,
        v: 0n,
        d: 1n,
        fibIndex: n,
        fibIndexBig: NBig,
        isSymbolicFib: true,
        approxReal: Infinity,
        approxText: formatAstrolargeFibApprox(NBig)
      };
    }
    const fn = fibBig(n);
    return {
      step: s,
      mode,
      label: `F_${n} = ${fn.toString().length > 18 ? fn.toString().slice(0, 15) + '…' : fn}`,
      shortLabel: `F_${n}`,
      u: fn,
      v: 0n,
      d: 1n,
      fibIndex: n,
      fibIndexBig: BigInt(n),
      approxReal: Number(fn)
    };
  }

  if (mode === 'lucas') {
    const n = Math.max(0, s * stride);
    const ln = lucasBig(n);
    return {
      step: s,
      mode,
      label: `L_${n} = ${ln.toString().length > 18 ? ln.toString().slice(0, 15) + '…' : ln}`,
      shortLabel: `L_${n}`,
      u: ln,
      v: 0n,
      d: 1n,
      fibIndex: n,
      approxReal: Number(ln)
    };
  }

  if (mode === 'ratio') {
    let a = fixedNum;
    let b = fixedDen;
    if (ratioAxis === 'den') {
      b = BigInt(Math.max(1, s));
    } else if (ratioAxis === 'num') {
      a = BigInt(s);
      if (b === 0n) b = 1n;
    } else {
      // Mediants / affine scrub: (a + s) / max(1, b + s)
      a = fixedNum + BigInt(s);
      b = BigInt(Math.max(1, Number(fixedDen) + s));
    }
    return {
      step: s,
      mode,
      label: `${a} / ${b}`,
      shortLabel: `${a}/${b}`,
      u: a,
      v: 0n,
      d: b,
      fibIndex: null,
      approxReal: Number(a) / Number(b)
    };
  }

  if (mode === 'convergent_phi') {
    const n = Math.max(1, s);
    const num = fibBig(n + 1);
    const den = fibBig(n);
    return {
      step: s,
      mode,
      label: `F_${n + 1}/F_${n} = ${num}/${den}`,
      shortLabel: `F_${n + 1}/F_${n}`,
      u: num,
      v: 0n,
      d: den,
      fibIndex: n,
      approxReal: Number(num) / Number(den)
    };
  }

  if (mode === 'convergent_sqrt5') {
    const n = Math.max(1, s);
    const num = lucasBig(n);
    const den = fibBig(n);
    return {
      step: s,
      mode,
      label: `L_${n}/F_${n} = ${num}/${den}`,
      shortLabel: `L_${n}/F_${n}`,
      u: num,
      v: 0n,
      d: den,
      fibIndex: n,
      approxReal: Number(num) / Number(den)
    };
  }

  // mode === 'algebraic': elements of Q(sqrt(5)) = (u + v*phi)/d
  const PHI_FLOAT = (1 + Math.sqrt(5)) / 2;
  if (algPreset === 'sqrt5_ratios') {
    // sqrt(5) / s = (-1 + 2*phi) / s
    const den = BigInt(Math.max(1, s));
    return {
      step: s,
      mode,
      label: den === 1n ? '√5 = 2φ - 1' : `√5 / ${den}`,
      shortLabel: den === 1n ? '√5' : `√5/${den}`,
      u: -1n,
      v: 2n,
      d: den,
      fibIndex: null,
      approxReal: Math.sqrt(5) / Number(den)
    };
  }
  if (algPreset === 'phi_ratios') {
    // phi / s
    const den = BigInt(Math.max(1, s));
    return {
      step: s,
      mode,
      label: den === 1n ? 'φ' : `φ / ${den}`,
      shortLabel: den === 1n ? 'φ' : `φ/${den}`,
      u: 0n,
      v: 1n,
      d: den,
      fibIndex: null,
      approxReal: PHI_FLOAT / Number(den)
    };
  }

  // Default algebraic preset: powers phi^k where k = s - 8 (scrubs negative & positive powers of phi!)
  const exp = s - 8;
  // phi^n = F_{n-1} + F_n * phi for all integers n (including n <= 0 via negafibonacci!)
  const uPow = fibBig(exp - 1);
  const vPow = fibBig(exp);
  return {
    step: s,
    mode,
    label: `φ^(${exp}) = ${uPow} + (${vPow})φ`,
    shortLabel: `φ^${exp}`,
    u: uPow,
    v: vPow,
    d: 1n,
    fibIndex: exp,
    approxReal: Math.pow(PHI_FLOAT, exp)
  };
}

/**
 * Computes the synchronized scrub dataset (window of rows + active cursor full 4-track analysis + timing).
 */
export function computeScrubDataset(config) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const {
    mode = 'ratio',
    cursor = 3,
    windowSize = 48,
    pBase = 11,
    fkIndex = 7,
    numDigits = 16,
    stride = 1,
    fixedNum = 1,
    fixedDen = 3,
    ratioAxis = 'den',
    algPreset = 'phi_ratios',
    adicWindow = 'raw',
    ladderAxis = 'v',
    ladderU = 1,
    ladderV = 18,
    includeMatrix = false,
    matrixMax = 16
  } = config;

  const pMeta = describePrimeBase(pBase);
  const fkMeta = describeFkBase(fkIndex);
  const pEvalOpts = { fkIdx: pMeta.fibIndex !== null ? BigInt(pMeta.fibIndex) : null };
  const fEvalOpts = { adicWindow };

  const minStep = (mode === 'ratio' && ratioAxis === 'den') ||
                  mode === 'golden_ladder' ||
                  mode === 'convergent_phi' ||
                  mode === 'convergent_sqrt5' ||
                  (mode === 'algebraic' && algPreset !== 'phi_powers')
    ? 1
    : 0;

  const probeParams = {
    stride,
    fixedNum,
    fixedDen,
    ratioAxis,
    algPreset,
    fkIndex,
    ladderAxis,
    ladderU,
    ladderV
  };

  const clampedCursor = Math.max(minStep, cursor);
  const half = Math.floor(windowSize / 2);
  const startStep = Math.max(minStep, clampedCursor - half);
  const endStep = startStep + windowSize - 1;

  const rows = [];
  let cursorRow = null;
  for (let st = startStep; st <= endStep; st++) {
    const probe = buildProbe(mode, st, probeParams);
    const pAdic = analyzeAdicExpansion(probe, pMeta.baseBig, null, numDigits, pEvalOpts);
    const fAdic = analyzeAdicExpansion(probe, fkMeta.baseBig, fkIndex, numDigits, fEvalOpts);
    const rowObj = {
      step: st,
      isCursor: st === clampedCursor,
      probe,
      pAdic,
      fAdic
    };
    if (st === clampedCursor) cursorRow = rowObj;
    rows.push(rowObj);
  }

  const activeProbe = cursorRow
    ? cursorRow.probe
    : buildProbe(mode, clampedCursor, probeParams);
  const activePAdic = cursorRow
    ? cursorRow.pAdic
    : analyzeAdicExpansion(activeProbe, pMeta.baseBig, null, numDigits, pEvalOpts);
  const activeFAdic = cursorRow
    ? cursorRow.fAdic
    : analyzeAdicExpansion(activeProbe, fkMeta.baseBig, fkIndex, numDigits, fEvalOpts);
  const activeBasePhi = analyzeBasePhi(activeProbe, Math.max(24, numDigits + 8));

  const numOrdinals = analyzeZeckendorfOrdinals(activeProbe.u, fkIndex, activeProbe);
  const denOrdinals = activeProbe.d > 1n ? analyzeZeckendorfOrdinals(activeProbe.d, fkIndex) : null;
  const phiCoeffOrdinals = activeProbe.v !== 0n ? analyzeZeckendorfOrdinals(activeProbe.v, fkIndex) : null;

  // Provide exact algebraic limit reference (Hensel fixed point vs Pisano orbit) when viewing convergents
  let limitComparison = null;
  if (mode === 'convergent_phi' || mode === 'convergent_sqrt5') {
    const limitProbe = mode === 'convergent_phi'
      ? { u: 0n, v: 1n, d: 1n, label: 'φ (x² - x - 1 = 0)' }
      : { u: -1n, v: 2n, d: 1n, label: '√5 (x² - 5 = 0)' };
    const pLim = analyzeAdicExpansion(limitProbe, pMeta.baseBig, null, numDigits, pEvalOpts);
    const fLim = analyzeAdicExpansion(limitProbe, fkMeta.baseBig, fkIndex, numDigits);
    const phiLim = analyzeBasePhi(limitProbe, 12);

    limitComparison = {
      targetName: limitProbe.label,
      pLim,
      fLim,
      phiLim
    };
  }

  const getUnitPeriod = (bPerp, baseBig) => {
    if (bPerp <= 1n) return 0;
    const key = `${bPerp}:${baseBig}`;
    if (unitCycleLenCache.has(key)) return unitCycleLenCache.get(key);
    const cyc = detectAdicCycle(1n, bPerp, baseBig, 128);
    const per = cyc.terminates ? 0 : (cyc.periodLength ?? -1);
    unitCycleLenCache.set(key, per);
    return per;
  };

  // Optional 2D Ratio Matrix (a x b periodicity & projection map)
  let ratioMatrix = null;
  if (includeMatrix) {
    const cells = [];
    for (let a = 1; a <= matrixMax; a++) {
      const rowCells = [];
      for (let b = 1; b <= matrixMax; b++) {
        const pr = { u: BigInt(a), v: 0n, d: BigInt(b) };
        const pDec = factorDenominatorAgainstBase(pr.u, pr.d, pMeta.baseBig);
        const fDec = factorDenominatorAgainstBase(pr.u, pr.d, fkMeta.baseBig);
        rowCells.push({
          a,
          b,
          pPeriod: getUnitPeriod(pDec.bPerp, pMeta.baseBig),
          fPeriod: getUnitPeriod(fDec.bPerp, fkMeta.baseBig),
          pProjected: pDec.bParallel > 1n,
          fProjected: fDec.bParallel > 1n,
          fPartialZeroDiv: fDec.isPartialZeroDivisor
        });
      }
      cells.push(rowCells);
    }
    ratioMatrix = cells;
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    computeMs: Number((t1 - t0).toFixed(2)),
    pMeta,
    fkMeta,
    adicWindow,
    startStep,
    endStep,
    rows,
    active: {
      probe: activeProbe,
      pAdic: activePAdic,
      fAdic: activeFAdic,
      basePhi: activeBasePhi,
      numOrdinals,
      denOrdinals,
      phiCoeffOrdinals,
      limitComparison
    },
    ratioMatrix
  };
}
