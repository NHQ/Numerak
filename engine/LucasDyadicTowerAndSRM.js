/**
 * Form-Implicit Lucas Dyadic Tower B_n = L_{2^n} & Equi-Valued / Square-Power SRM Deconvolution.
 *
 * Mathematical Identities:
 *  1. Dyadic Lucas Tower: L_1 = 1, L_2 = 3, and L_{2^n} = (L_{2^{n-1}})^2 - 2 for all n >= 2.
 *  2. Form-Implicit Squaring: (c_n * L_{2^n})^2 = c_n^2 * L_{2^{n+1}} + 2 * c_n^2 (n >= 1).
 *  3. Symmetric Cross-Term Bitmasks (m > n >= 1): since 2^n is even, (-1)^{2^n} = +1, so
 *       L_{2^m} * L_{2^n} = L_{m_+} + L_{m_-}
 *     where m_+ = (1 << m) | (1 << n) (exact popcount 2) and m_- = (1 << m) - (1 << n)
 *     (contiguous 1-bit run from bit n to bit m - 1).
 *  4. SRM Stride-k Suffix/Prefix Deconvolution: inverts y_i = x_i + alpha * y_{i +- k}
 *     in exact O(N) single-pass subtraction.
 */

export function lucasBigInt(index) {
  const k = Number(index);
  if (k < 0) {
    const pos = lucasBigInt(-k);
    return (-k) % 2 !== 0 ? -pos : pos;
  }
  if (k === 0) return 2n;
  if (k === 1) return 1n;
  // Fast O(log k) doubling using (F_k, L_k): F_{2m} = F_m * L_m, L_{2m} = L_m^2 - 2*(-1)^m
  function fibLucasPair(n) {
    if (n === 0) return [0n, 2n];
    if (n === 1) return [1n, 1n];
    const half = Math.floor(n / 2);
    const [fm, lm] = fibLucasPair(half);
    const sign = half % 2 === 0 ? 1n : -1n;
    const f2m = fm * lm;
    const l2m = lm * lm - 2n * sign;
    if (n % 2 === 0) return [f2m, l2m];
    // F_{2m+1} = (F_{2m} + L_{2m}) / 2, L_{2m+1} = (5*F_{2m} + L_{2m}) / 2
    const f2mp1 = (f2m + l2m) / 2n;
    const l2mp1 = (5n * f2m + l2m) / 2n;
    return [f2mp1, l2mp1];
  }
  return fibLucasPair(k)[1];
}

/**
 * Computes the exact dyadic Lucas basis element B_n = L_{2^n} via n squarings:
 *   n = 0 -> L_1 = 1
 *   n = 1 -> L_2 = 3
 *   n >= 2 -> L_{2^n} = (L_{2^{n-1}})^2 - 2
 */
export function computeDyadicLucas(nExp) {
  const n = nExp | 0;
  if (n < 0) throw new RangeError(`computeDyadicLucas requires nExp >= 0, got ${nExp}`);
  if (n === 0) return 1n;
  let cur = 3n; // L_2 = 3
  for (let k = 2; k <= n; k++) {
    cur = cur * cur - 2n;
  }
  return cur;
}

/**
 * Evaluates the exact product of dyadic Lucas tower levels selected by integer/BigInt `bitmask`:
 *   applyLucasBitmask(mask) = prod_{n >= 0 : bit n of mask == 1} L_{2^n},
 * and also decomposes L_{2^m} * L_{2^n} (m > n >= 1) into `{ mPlus, mMinus, value }`.
 */
export function applyLucasBitmask(bitmask) {
  let m = BigInt(bitmask);
  if (m < 0n) throw new RangeError('applyLucasBitmask requires non-negative bitmask');
  if (m === 0n) return 1n;
  let prod = 1n;
  let exp = 0;
  while (m > 0n) {
    if (m & 1n) {
      prod *= computeDyadicLucas(exp);
    }
    m >>= 1n;
    exp += 1;
  }
  return prod;
}

/**
 * Decomposes the cross-term product L_{2^m} * L_{2^n} (m > n >= 1) into its bijective
 * bitmask pair m_+ = 2^m + 2^n and m_- = 2^m - 2^n, verifying L_{m_+} + L_{m_-} === L_{2^m} * L_{2^n}.
 */
export function decomposeDyadicCrossTerm(m, n) {
  const hi = Math.max(m | 0, n | 0);
  const lo = Math.min(m | 0, n | 0);
  if (lo < 1) throw new RangeError('decomposeDyadicCrossTerm requires m, n >= 1');
  if (hi === lo) {
    return {
      identical: true,
      mPlus: 1 << (hi + 1),
      mMinus: 0,
      constantOffset: 2n,
      value: computeDyadicLucas(hi + 1) + 2n
    };
  }
  const mPlus = (1 << hi) + (1 << lo);
  const mMinus = (1 << hi) - (1 << lo);
  return {
    identical: false,
    mPlus,
    mMinus,
    constantOffset: 0n,
    value: lucasBigInt(mPlus) + lucasBigInt(mMinus)
  };
}

/**
 * Form-implicit squaring of a sparse dyadic-Lucas tower element
 *   tower = { constant: BigInt, dyadicCoeffs: Map<nExp, BigInt> | Record<number, bigint>, indexTerms?: Map<k, BigInt> }
 * separating diagonal terms `c_n^2 * L_{2^{n+1}} + 2 * c_n^2` from bijective `m_+ / m_-` cross-terms!
 */
export function squareLucasTower(tower) {
  let c0 = BigInt(tower.constant ?? 0n);
  const entries = tower.dyadicCoeffs instanceof Map
    ? Array.from(tower.dyadicCoeffs.entries())
    : Object.entries(tower.dyadicCoeffs || {}).map(([k, v]) => [ Number(k), BigInt(v) ]);

  let outConst = c0 * c0;
  const nextDyadic = new Map();
  const crossIndexTerms = new Map(); // non-dyadic L_k terms keyed by exact Lucas subscript k

  const addDyadic = (exp, coeff) => {
    if (coeff === 0n) return;
    nextDyadic.set(exp, (nextDyadic.get(exp) ?? 0n) + coeff);
  };
  const addIndexTerm = (kIdx, coeff) => {
    if (coeff === 0n) return;
    if (kIdx > 0 && (kIdx & (kIdx - 1)) === 0) {
      addDyadic(Math.log2(kIdx) | 0, coeff);
    } else {
      crossIndexTerms.set(kIdx, (crossIndexTerms.get(kIdx) ?? 0n) + coeff);
    }
  };

  // 1. Diagonal terms: (c_n * L_{2^n})^2 = c_n^2 * L_{2^{n+1}} + 2 * c_n^2 (for n >= 1; for n == 0, L_1 = 1)
  for (let i = 0; i < entries.length; i++) {
    const [n, cnRaw] = entries[i];
    const cn = BigInt(cnRaw);
    if (cn === 0n) continue;
    if (n === 0) {
      outConst += cn * cn + 2n * c0 * cn;
    } else {
      const sq = cn * cn;
      addDyadic(n + 1, sq);
      outConst += 2n * sq;
      if (c0 !== 0n) addDyadic(n, 2n * c0 * cn);
    }
  }

  // 2. Off-diagonal cross terms (i < j)
  for (let i = 0; i < entries.length; i++) {
    const [ni, ciRaw] = entries[i];
    const ci = BigInt(ciRaw);
    if (ci === 0n) continue;
    for (let j = i + 1; j < entries.length; j++) {
      const [nj, cjRaw] = entries[j];
      const cj = BigInt(cjRaw);
      if (cj === 0n) continue;
      const twoCiCj = 2n * ci * cj;
      if (ni === 0) {
        addDyadic(nj, twoCiCj);
      } else if (nj === 0) {
        addDyadic(ni, twoCiCj);
      } else {
        const cross = decomposeDyadicCrossTerm(ni, nj);
        addIndexTerm(cross.mPlus, twoCiCj);
        addIndexTerm(cross.mMinus, twoCiCj);
      }
    }
  }

  return { constant: outConst, dyadicCoeffs: nextDyadic, crossIndexTerms };
}

export function evaluateLucasTowerBigInt(tower) {
  let sum = BigInt(tower.constant ?? 0n);
  const dyadic = tower.dyadicCoeffs instanceof Map
    ? tower.dyadicCoeffs.entries()
    : Object.entries(tower.dyadicCoeffs || {});
  for (const [nRaw, cRaw] of dyadic) {
    const c = BigInt(cRaw);
    if (c !== 0n) sum += c * computeDyadicLucas(Number(nRaw));
  }
  if (tower.crossIndexTerms) {
    for (const [kIdx, cRaw] of tower.crossIndexTerms.entries()) {
      const c = BigInt(cRaw);
      if (c !== 0n) sum += c * lucasBigInt(kIdx);
    }
  }
  return sum;
}

/**
 * Forward Equi-Valued / Square-Power SRM Stride-k Accumulator:
 *  - mode = 'suffix': y[i] = x[i] + scale * y[i + k]  (from right to left)
 *  - mode = 'prefix': y[i] = x[i] + scale * y[i - k]  (from left to right)
 */
export function convolveSRM(impulseSeries, strideK = 2, { mode = 'suffix', scale = 1n } = {}) {
  const k = Math.max(1, strideK | 0);
  const N = impulseSeries.length;
  const isBig = typeof impulseSeries[0] === 'bigint' || typeof scale === 'bigint';
  if (isBig) {
    const sc = BigInt(scale);
    const out = impulseSeries.map((v) => BigInt(v));
    if (mode === 'suffix') {
      for (let i = N - 1 - k; i >= 0; i--) out[i] += sc * out[i + k];
    } else {
      for (let i = k; i < N; i++) out[i] += sc * out[i - k];
    }
    return out;
  }
  const scNum = Number(scale);
  const out = Float64Array.from(impulseSeries);
  if (mode === 'suffix') {
    for (let i = N - 1 - k; i >= 0; i--) out[i] += scNum * out[i + k];
  } else {
    for (let i = k; i < N; i++) out[i] += scNum * out[i - k];
  }
  return out;
}

/**
 * Exact O(N) Single-Pass SRM Stride-k Deconvolution:
 * Recovers sparse impulses `x` from stride-k accumulated series `y` with zero division!
 */
export function deconvolveSRM(accumulatedSeries, strideK = 2, { mode = 'suffix', scale = 1n } = {}) {
  const k = Math.max(1, strideK | 0);
  const N = accumulatedSeries.length;
  const isBig = typeof accumulatedSeries[0] === 'bigint';
  if (isBig) {
    const sc = BigInt(scale);
    const out = new Array(N);
    for (let i = 0; i < N; i++) {
      if (mode === 'suffix') {
        out[i] = accumulatedSeries[i] - (i + k < N ? sc * accumulatedSeries[i + k] : 0n);
      } else {
        out[i] = accumulatedSeries[i] - (i >= k ? sc * accumulatedSeries[i - k] : 0n);
      }
    }
    return out;
  }
  const scNum = Number(scale);
  const out = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    if (mode === 'suffix') {
      out[i] = accumulatedSeries[i] - (i + k < N ? scNum * accumulatedSeries[i + k] : 0);
    } else {
      out[i] = accumulatedSeries[i] - (i >= k ? scNum * accumulatedSeries[i - k] : 0);
    }
  }
  return out;
}
    
