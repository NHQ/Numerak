import { NumerakMathAPI } from '../../math_api.js';

export const towerMathAPI = new NumerakMathAPI();

const _smallFactorCache = new Map();
const _primePisanoFactorsCache = new Map();

const LOG2_PHI = Math.log2((1 + Math.sqrt(5)) / 2); // 0.6942419136306173
const HALF_LOG2_5 = 0.5 * Math.log2(5);             // 1.160964047443681
const LOG2_LOG2_PHI = Math.log2(LOG2_PHI);           // -0.5264896537803888

function factorBigIntCached(nInput) {
  let n = BigInt(nInput);
  if (n < 0n) n = -n;
  if (n <= 1n) return new Map();
  const key = n.toString();
  if (_smallFactorCache.has(key)) {
    return new Map(_smallFactorCache.get(key));
  }

  const factors = towerMathAPI._factorBigInt(n);
  _smallFactorCache.set(key, new Map(factors));
  return new Map(factors);
}

function getPrimePisanoFactors(p) {
  const key = p.toString();
  if (_primePisanoFactorsCache.has(key)) {
    return _primePisanoFactorsCache.get(key);
  }
  const piP = towerMathAPI.pisanoPeriod(p);
  const fMap = factorBigIntCached(piP);
  _primePisanoFactorsCache.set(key, fMap);
  return fMap;
}

function lcmFactorMaps(target, source) {
  for (const [prime, exp] of source.entries()) {
    const prev = target.get(prime) || 0n;
    if (exp > prev) target.set(prime, exp);
  }
}

export function pisanoFactorMap(modFactors) {
  const lcmMap = new Map();
  for (const [p, e] of modFactors.entries()) {
    if (e <= 0n) continue;
    const termMap = new Map(getPrimePisanoFactors(p));
    if (e > 1n) {
      termMap.set(p, (termMap.get(p) || 0n) + (e - 1n));
    }
    lcmFactorMaps(lcmMap, termMap);
  }
  return lcmMap;
}

function materializeFactorMap(fMap) {
  let prod = 1n;
  for (const [p, e] of fMap.entries()) {
    if (e > 0n) prod *= p ** e;
  }
  return prod;
}

function lcmBigInt(a, b) {
  if (a === 0n || b === 0n) return 0n;
  return (a / towerMathAPI._gcdBigInt(a, b)) * b;
}

export function cpuLucas(kInput) {
  const k = BigInt(kInput);
  if (k === 0n) return 2n;
  if (k === 1n) return 1n;
  if (k < 0n) {
    const pos = cpuLucas(-k);
    return (-k) % 2n === 0n ? pos : -pos;
  }
  return towerMathAPI._cpuFib(k + 1n) + towerMathAPI._cpuFib(k - 1n);
}

/**
 * Evaluates a Superpower G-Tower [t_0, t_1, ..., t_{L-1}] = F_{F_{...F_{t_0} + t_1...} + t_{L-1}}
 * modulo B^powerExp with zero upper limits on tower depth L, base index k, or digit count D.
 * Uses symbolic Matijasevic-Lucas period recurrence P_j = C_j * B^(D - j) when kIndex is given
 * so even 100+ digit radices B = F_k or L_k never require factoring B.
 */
export function evalTowerBasePower(indices, baseVal, powerExp, adicKind = null, kIndex = null) {
  if (!Array.isArray(indices) || indices.length === 0) {
    throw new Error('evalTowerBasePower requires a non-empty tower array');
  }
  const D = Math.max(1, Math.trunc(powerExp));
  const expBig = BigInt(D);
  const baseBig = BigInt(baseVal);
  const mod0 = baseBig ** expBig;

  let piBase1 = null;
  if (kIndex !== null && adicKind === 'g' && kIndex >= 3) {
    const kBig = BigInt(kIndex);
    piBase1 = kBig === 3n ? 3n : kBig % 2n === 0n ? 2n * kBig : 4n * kBig;
  } else if (kIndex !== null && adicKind === 'phi' && kIndex >= 2) {
    const kBig = BigInt(kIndex);
    piBase1 = kBig % 2n === 1n ? 2n * kBig : 4n * kBig;
  }

  // Build period chain [mod_0, mod_1, ..., mod_{chainDepth}]
  const chainDepth = Math.max(1, indices.length - 1);
  let modChain;

  if (piBase1 !== null) {
    // Symbolic recurrence P_j = C_j * B^(E_j): only factors tiny C_j (~ 4k), never B!
    modChain = [mod0];
    let curC = 1n;
    let curE = D;
    for (let j = 0; j < chainDepth; j++) {
      const piC = curC > 1n ? towerMathAPI.pisanoPeriod(curC) : 1n;
      if (curE <= 0) {
        curC = piC;
        curE = 0;
      } else if (curE === 1) {
        curC = lcmBigInt(piC, piBase1);
        curE = 0;
      } else {
        curC = lcmBigInt(piC, piBase1);
        curE = curE - 1;
      }
      const nextMod = curE > 0 ? curC * (baseBig ** BigInt(curE)) : curC;
      modChain.push(nextMod);
    }
  } else {
    const baseFactors = factorBigIntCached(baseBig);
    const mod0Factors = new Map();
    for (const [p, a] of baseFactors.entries()) {
      mod0Factors.set(p, a * expBig);
    }
    const factorChain = [mod0Factors];
    let curFactors = mod0Factors;
    for (let i = 0; i < chainDepth; i++) {
      curFactors = pisanoFactorMap(curFactors);
      factorChain.push(curFactors);
      if (curFactors.size === 0) break;
    }
    modChain = factorChain.map(materializeFactorMap);
  }

  const period1 = modChain[1] || 1n;

  if (indices.length === 1) {
    const t0 = BigInt(indices[0]);
    const topModPeriod = period1 > 0n ? ((t0 % period1) + period1) % period1 : t0;
    const residue = towerMathAPI.fibMod(t0, mod0);
    return { residue, mod: mod0, topModPeriod, period1, exactZeroTower: t0 === 0n };
  }

  let currentVal = BigInt(indices[0]);
  for (let i = 1; i < indices.length; i++) {
    const offset = BigInt(indices[i]);
    const levelMod = modChain[Math.min(indices.length - i, modChain.length - 1)];
    const fibVal = towerMathAPI.fibMod(currentVal, levelMod);
    currentVal = levelMod > 0n
      ? (((fibVal + offset) % levelMod) + levelMod) % levelMod
      : (fibVal + offset);
  }

  const residue = towerMathAPI.fibMod(currentVal, mod0);
  return {
    residue,
    mod: mod0,
    topModPeriod: currentVal,
    period1,
    exactZeroTower: false
  };
}

/**
 * Divide-and-conquer radix extraction so even 10,000+ digits extract in milliseconds
 * instead of O(D^2) repeated BigInt division.
 */
function fillDigitsDivideAndConquer(val, baseBig, powCache, offset, count, out) {
  if (val === 0n) {
    for (let i = 0; i < count; i++) out[offset + i] = 0n;
    return;
  }
  if (count <= 48) {
    let temp = val;
    for (let i = 0; i < count; i++) {
      out[offset + i] = temp % baseBig;
      temp /= baseBig;
    }
    return;
  }
  const half = count >> 1;
  let splitPow = powCache.get(half);
  if (splitPow === undefined) {
    splitPow = baseBig ** BigInt(half);
    powCache.set(half, splitPow);
  }
  const low = val % splitPow;
  const high = val / splitPow;
  fillDigitsDivideAndConquer(low, baseBig, powCache, offset, half, out);
  fillDigitsDivideAndConquer(high, baseBig, powCache, offset + half, count - half, out);
}

export function extractRadixDigits(residue, baseBig, count) {
  const bigDigits = new Array(count);
  if (count > 96) {
    fillDigitsDivideAndConquer(residue, baseBig, new Map(), 0, count, bigDigits);
  } else {
    let temp = residue;
    for (let i = 0; i < count; i++) {
      bigDigits[i] = temp % baseBig;
      temp /= baseBig;
    }
  }
  let trailingZeros = 0;
  while (trailingZeros < count && bigDigits[trailingZeros] === 0n) {
    trailingZeros++;
  }
  const isSafeNum = baseBig <= 9007199254740991n;
  const digits = isSafeNum ? bigDigits.map(Number) : bigDigits;
  return { digits, bigDigits, trailingZeros, isSafeNum };
}

export function computeZone2Length(adicKind, kNum, baseBig, zeroBoundary) {
  if (zeroBoundary <= 0) return 0;
  const kBig = BigInt(kNum);
  if (adicKind === 'g') {
    if (kBig === 3n) {
      if (zeroBoundary === 1) return 1;
      const v = Math.max(1, zeroBoundary - 1);
      return Math.max(1, 2 * v - 1);
    }
    return towerMathAPI._gSignatureLength(kBig, baseBig, zeroBoundary);
  }
  if (baseBig % 6n === 0n) {
    return zeroBoundary === 1 ? 0 : 2 * zeroBoundary - 1;
  }
  if (baseBig % 3n === 0n) {
    return Math.max(1, 2 * zeroBoundary - 1);
  }
  return 2 * zeroBoundary;
}

function formatCompactInt(n) {
  return Math.round(n).toLocaleString('en-US');
}

function formatFloatSci(log10Val) {
  if (log10Val < 9) {
    return formatCompactInt(Math.pow(10, log10Val));
  }
  const exp = Math.floor(log10Val);
  const mant = Math.pow(10, log10Val - exp);
  return `${mant.toFixed(2)}e+${exp}`;
}

function cpuSignedFib(nInput) {
  const n = BigInt(nInput);
  if (n === 0n) return 0n;
  if (n > 0n) return towerMathAPI._cpuFib(n);
  const absN = -n;
  const f = towerMathAPI._cpuFib(absN);
  return absN % 2n === 1n ? f : -f;
}

/**
 * Computes exact or asymptotic Base-2 bit length of G[t_0, t_1, ..., t_{L-1}].
 */
export function estimateTowerBitLength(tower) {
  if (!Array.isArray(tower) || tower.length === 0) {
    return { exactBits: 0, label: '0 bits' };
  }

  let exactVal = BigInt(tower[0]);
  let level = 0;

  while (level < tower.length) {
    const absV = exactVal < 0n ? -exactVal : exactVal;
    const isLast = level === tower.length - 1;

    if (absV <= 4096n) {
      const fibV = cpuSignedFib(exactVal);
      if (isLast) {
        const mag = fibV < 0n ? -fibV : fibV;
        const bits = mag === 0n ? 0 : mag.toString(2).length;
        return { exactBits: bits, label: `${bits.toLocaleString('en-US')} bits` };
      }
      exactVal = fibV + BigInt(tower[level + 1]);
      level++;
      continue;
    }

    // Now absV > 4096, so F_{exactVal} is astronomically large, and offsets t_{j} (small/medium)
    // become negligible unless t_{j} itself dominates, so we switch to log2 tracking!
    // log2(|F_N|) ≈ |N| * log2(phi) - 0.5 * log2(5)
    let log2Fib;
    const absBitLen = absV.toString(2).length;
    if (absBitLen <= 52) {
      const asNum = Number(absV);
      log2Fib = asNum * LOG2_PHI - HALF_LOG2_5;
    } else {
      // Even absV overflows float64: switch directly to log2(log2(|F_N|))
      const topShift = absBitLen - 52;
      const topMant = Number(absV >> BigInt(topShift));
      const log2AbsV = Math.log2(topMant) + topShift;
      const log2Log2Fib = log2AbsV + LOG2_LOG2_PHI;
      const remainingApps = tower.length - 1 - level;
      return formatTetrationBits(remainingApps + 1, log2Log2Fib);
    }

    if (isLast) {
      if (log2Fib < 1e12) {
        const approxBits = Math.floor(log2Fib) + 1;
        return { exactBits: approxBits, label: `${approxBits.toLocaleString('en-US')} bits` };
      }
      const log10Bits = log2Fib * Math.LOG10E * Math.LN2;
      return { exactBits: null, label: `~${formatFloatSci(log10Bits)} bits` };
    }

    // Next level applies F_{...}: log2(bits of next F) = log2(|F_exactVal| * log2(phi)) = log2Fib + log2(log2(phi))
    const log2NextBits = log2Fib + LOG2_LOG2_PHI;
    const extraLevelsAfterNext = tower.length - 2 - level;
    return formatTetrationBits(extraLevelsAfterNext + 1, log2NextBits);
  }

  return { exactBits: 0, label: '0 bits' };
}

function formatTetrationBits(powerHeight, topExponent) {
  const expText =
    topExponent < 1e9
      ? formatCompactInt(topExponent)
      : formatFloatSci(topExponent * Math.LOG10E * Math.LN2);

  if (powerHeight === 1) {
    return { exactBits: null, label: `~2^(${expText}) bits` };
  }
  if (powerHeight === 2) {
    return { exactBits: null, label: `~2^(2^${expText}) bits` };
  }
  return { exactBits: null, label: `~2↑↑${powerHeight + 1} (${expText}) bits` };
}

export const TOWER_PRESETS = [
  {
    id: 'pisano24',
    label: 'G[24, 0, 0, 0]',
    subtitle: '24-Cone Fixed Tower (v₁=5, v₂=9 in F₄=3)',
    tower: [24, 0, 0, 0],
    recommendedAdic: 'g',
    recommendedK: 4
  },
  {
    id: 'cone120',
    label: 'G[120, 0, 0, 0]',
    subtitle: 'Universal 120-Cone (F₈=21)',
    tower: [120, 0, 0, 0],
    recommendedAdic: 'g',
    recommendedK: 8
  },
  {
    id: 'staircase25',
    label: 'G[25, 0, 0, 0]',
    subtitle: '5-Adic Staircase (F₅=5)',
    tower: [25, 0, 0, 0],
    recommendedAdic: 'g',
    recommendedK: 5
  },
  {
    id: 'phi_lucas48',
    label: 'G[48, 0, 0, 0]',
    subtitle: 'φ⁴-Lucas Cone (L₄=7)',
    tower: [48, 0, 0, 0],
    recommendedAdic: 'phi',
    recommendedK: 4
  },
  {
    id: 'perturbed',
    label: 'G[15, 3, 7, 0]',
    subtitle: 'Offset Perturbed 4-Tower (F₇=13)',
    tower: [15, 3, 7, 0],
    recommendedAdic: 'g',
    recommendedK: 7
  }
];

export function formatGNestedString(tower) {
  if (!Array.isArray(tower) || tower.length === 0) return 'F_0';
  let expr = `F_${tower[0]}`;
  for (let i = 1; i < tower.length; i++) {
    const off = Number(tower[i]);
    const offStr = off === 0 ? '' : off > 0 ? `+${off}` : `${off}`;
    expr = `F_{${expr}${offStr}}`;
  }
  return expr;
}

/**
 * Evaluates the LSB digit sequence for a G-notation tower in either G-adic (base F_k)
 * or phi-adic (Lucas Golden-power trace base L_k = Tr(phi^k)), with optional v_3 bypass.
 */
export function evaluateTowerV3({
  tower = [24, 0, 0, 0],
  adicKind = 'g',
  baseIndex = 4,
  numDigits = 48,
  bypassPrefix = true
} = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const sanitizedTower = (Array.isArray(tower) && tower.length > 0 ? tower : [12]).map((x) => {
    const n = Number(x);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  });

  const kind = adicKind === 'phi' ? 'phi' : 'g';
  const kMin = kind === 'phi' ? 2 : 3;
  const kVal = Math.max(kMin, Math.trunc(Number(baseIndex) || 4));
  const D = Math.max(1, Math.trunc(Number(numDigits) || 48));

  const baseBig = kind === 'phi' ? cpuLucas(kVal) : towerMathAPI._cpuFib(BigInt(kVal));
  const radixStr = baseBig.toString();
  const radixNum = baseBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(baseBig) : Infinity;

  let probeDigits = Math.max(48, D + 16);
  let evalRes = evalTowerBasePower(sanitizedTower, baseBig, probeDigits, kind, kVal);
  let extracted = extractRadixDigits(evalRes.residue, baseBig, probeDigits);

  if (!evalRes.exactZeroTower && extracted.trailingZeros === probeDigits && probeDigits < 256) {
    probeDigits = 256;
    evalRes = evalTowerBasePower(sanitizedTower, baseBig, probeDigits, kind, kVal);
    extracted = extractRadixDigits(evalRes.residue, baseBig, probeDigits);
  }

  const isExactZero = evalRes.exactZeroTower;
  const v1Zeros = isExactZero ? 0 : extracted.trailingZeros;
  const v2SigLen = isExactZero ? 0 : computeZone2Length(kind, kVal, baseBig, v1Zeros);
  const v3Start = v1Zeros + v2SigLen;
  const activeStart = bypassPrefix ? v3Start : 0;

  const totalRequired = activeStart + D;
  if (totalRequired > probeDigits) {
    evalRes = evalTowerBasePower(sanitizedTower, baseBig, totalRequired, kind, kVal);
    extracted = extractRadixDigits(evalRes.residue, baseBig, totalRequired);
  }

  const rawBigSlice = extracted.bigDigits;
  const v2Preview =
    v2SigLen > 0
      ? rawBigSlice
          .slice(v1Zeros, Math.min(v1Zeros + v2SigLen, v1Zeros + 6))
          .map((d) => d.toString())
      : [];

  const denomBig = baseBig > 1n ? baseBig - 1n : 1n;
  const denomNum = extracted.isSafeNum ? Number(denomBig) : 0;

  const v3Digits = rawBigSlice.slice(activeStart, activeStart + D).map((dBig, offset) => {
    const normalized = extracted.isSafeNum
      ? denomNum > 0
        ? Number(dBig) / denomNum
        : 0
      : Number((dBig * 16777215n) / denomBig) / 16777215;
    const digit = extracted.isSafeNum ? Number(dBig) : dBig.toString();
    return {
      offset,
      placeIndex: activeStart + offset,
      digit,
      normalized
    };
  });

  const bitInfo = estimateTowerBitLength(sanitizedTower);
  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

  return {
    tower: sanitizedTower,
    gNotation: `G[${sanitizedTower.join(', ')}]`,
    nestedFormula: formatGNestedString(sanitizedTower),
    bitLengthLabel: bitInfo.label,
    adicKind: kind,
    k: kVal,
    radix: Number.isFinite(radixNum) ? radixNum : radixStr,
    radixStr,
    baseSymbol: kind === 'phi' ? `L_${kVal}` : `F_${kVal}`,
    isExactZero,
    v1Zeros,
    v2SigLen,
    v3Start,
    activeStart,
    bypassPrefix,
    v2Preview,
    numDigits: D,
    v3Digits,
    topIndexModPeriod: evalRes.topModPeriod.toString(),
    elapsedMs
  };
}
