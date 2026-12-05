import * as GoldenDorf from '../GoldenDorf.js';

export const M18 = 2584;
export const ZECK_12_WEIGHTS = Int32Array.from([1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233]);
export const ZECK_12_COUNT = 12;
export const ZECK_12_SUM = 608;

const FIB_TABLE_16 = Int32Array.from([0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610]);

export function balancedDivRem(acc, denom) {
  const a = acc | 0;
  const d = denom | 0;
  if (d <= 0) {
    throw new RangeError(`balancedDivRem requires positive integer denom, got ${denom}`);
  }
  let q = Math.trunc(a / d) | 0;
  let r = (a - Math.imul(q, d)) | 0;
  if (r < 0) {
    r = (r + d) | 0;
    q = (q - 1) | 0;
  }
  const upper = (d - 1) >> 1;
  if (r > upper) {
    r = (r - d) | 0;
    q = (q + 1) | 0;
  }
  return { q, r };
}

export function euclideanDivRem(acc, denom) {
  const a = acc | 0;
  const d = denom | 0;
  if (d <= 0) {
    throw new RangeError(`euclideanDivRem requires positive integer denom, got ${denom}`);
  }
  let q = Math.trunc(a / d) | 0;
  let r = (a - Math.imul(q, d)) | 0;
  if (r < 0) {
    r = (r + d) | 0;
    q = (q - 1) | 0;
  }
  return { q, r };
}

export function rezeroBipolarRails(posRails, negRails) {
  for (let o = 0; o < ZECK_12_COUNT; o++) {
    let p = posRails[o] | 0;
    let n = negRails[o] | 0;
    if (p < 0) {
      n = (n - p) | 0;
      p = 0;
    }
    if (n < 0) {
      p = (p - n) | 0;
      n = 0;
    }
    const cm = p < n ? p : n;
    posRails[o] = (p - cm) | 0;
    negRails[o] = (n - cm) | 0;
  }
  return { posRails, negRails };
}

export function readSignedBands(posRails, negRails) {
  const out = new Int32Array(ZECK_12_COUNT);
  for (let o = 0; o < ZECK_12_COUNT; o++) {
    out[o] = (posRails[o] - negRails[o]) | 0;
  }
  return out;
}

export function reconstructTelescopicSum(posRails, negRails) {
  let sum = 0;
  for (let o = 0; o < ZECK_12_COUNT; o++) {
    sum = (sum + ((posRails[o] - negRails[o]) | 0)) | 0;
  }
  return sum;
}

export function createCrossoverState() {
  return {
    posRails: new Int32Array(ZECK_12_COUNT),
    negRails: new Int32Array(ZECK_12_COUNT),
    remBufO: new Int32Array(ZECK_12_COUNT),
  };
}

export function stepZeck12Crossover(inputSample, posRails, negRails, remBufO) {
  const B_old = new Int32Array(ZECK_12_COUNT);
  for (let o = 0; o < ZECK_12_COUNT; o++) {
    B_old[o] = (posRails[o] - negRails[o]) | 0;
  }

  const L_prev = new Int32Array(ZECK_12_COUNT);
  L_prev[ZECK_12_COUNT - 1] = B_old[ZECK_12_COUNT - 1];
  for (let o = ZECK_12_COUNT - 2; o >= 0; o--) {
    L_prev[o] = (L_prev[o + 1] + B_old[o]) | 0;
  }

  const L_new = new Int32Array(ZECK_12_COUNT);
  const B_new = new Int32Array(ZECK_12_COUNT);
  L_new[0] = inputSample | 0;

  for (let o = 0; o < ZECK_12_COUNT - 1; o++) {
    const denom = ZECK_12_WEIGHTS[o + 1];
    const diff = (L_new[o] - L_prev[o + 1]) | 0;
    const acc = (diff + (remBufO[o] | 0)) | 0;
    const { q: delta, r: remNext } = balancedDivRem(acc, denom);
    remBufO[o] = remNext;
    L_new[o + 1] = (L_prev[o + 1] + delta) | 0;
    B_new[o] = (L_new[o] - L_new[o + 1]) | 0;
  }

  B_new[ZECK_12_COUNT - 1] = L_new[ZECK_12_COUNT - 1];
  remBufO[ZECK_12_COUNT - 1] = balancedDivRem(
    (B_new[ZECK_12_COUNT - 1] + (remBufO[ZECK_12_COUNT - 1] | 0)) | 0,
    ZECK_12_WEIGHTS[ZECK_12_COUNT - 1]
  ).r;

  for (let o = 0; o < ZECK_12_COUNT; o++) {
    const dB = (B_new[o] - B_old[o]) | 0;
    if (dB >= 0) {
      posRails[o] = ((posRails[o] | 0) + dB) | 0;
    } else {
      negRails[o] = ((negRails[o] | 0) - dB) | 0;
    }
  }
  rezeroBipolarRails(posRails, negRails);

  return {
    bands: B_new,
    reconstructed: reconstructTelescopicSum(posRails, negRails),
  };
}

export function encodeZeck12Mask(n) {
  if (!Number.isInteger(n) || n < 0 || n > ZECK_12_SUM) {
    throw new RangeError(`encodeZeck12Mask requires integer n in [0, ${ZECK_12_SUM}], got ${n}`);
  }
  let rem = n | 0;
  let mask = 0;
  for (let i = ZECK_12_COUNT - 1; i >= 0; i--) {
    const w = ZECK_12_WEIGHTS[i];
    if (rem >= w) {
      mask |= (1 << i);
      rem = (rem - w) | 0;
    }
  }
  return mask;
}

export function decodeZeck12Mask(mask) {
  const m = mask & 0xFFF;
  let sum = 0;
  for (let i = 0; i < ZECK_12_COUNT; i++) {
    if ((m & (1 << i)) !== 0) {
      sum = (sum + ZECK_12_WEIGHTS[i]) | 0;
    }
  }
  return sum;
}

function resolveGoldenDorfRoots(val) {
  if (val === 0) return [];
  const cls = GoldenDorf.GoldenDorf ?? GoldenDorf.default ?? GoldenDorf;
  if (cls && typeof cls.fromBigInt === 'function') {
    const dorf = cls.fromBigInt(BigInt(val));
    if (dorf && typeof dorf.getRoots === 'function') {
      const roots = dorf.getRoots().map((r) => Number(r) | 0).filter((r) => r > 0);
      if (typeof cls.reduceZeckendorf === 'function') {
        return cls.reduceZeckendorf(roots);
      }
      return roots;
    }
  }
  if (cls && typeof cls.factorIntegerToZeckendorf === 'function') {
    return cls.factorIntegerToZeckendorf(BigInt(val)).map((r) => Number(r) | 0);
  }
  let rem = val | 0;
  const roots = [];
  for (let k = 14; k >= 2; k--) {
    const f = FIB_TABLE_16[k];
    if (rem >= f) {
      roots.push(k);
      rem = (rem - f) | 0;
    }
  }
  return roots;
}

export function verifyGoldenDorfParity(n) {
  if (!Number.isInteger(n) || n < 0 || n > ZECK_12_SUM) {
    throw new RangeError(`verifyGoldenDorfParity requires integer n in [0, ${ZECK_12_SUM}], got ${n}`);
  }
  const val = n | 0;
  const mask = encodeZeck12Mask(val);
  const sum = decodeZeck12Mask(mask);
  const noAdjacentOnes = (mask & (mask << 1)) === 0;

  const rawRoots = resolveGoldenDorfRoots(val);
  const normRoots = [];
  let gdSum = 0;
  for (let i = 0; i < rawRoots.length; i++) {
    const rawIdx = Number(rawRoots[i]) | 0;
    if (rawIdx === 0) continue;
    const idx = rawIdx === 1 ? 2 : rawIdx;
    normRoots.push(idx);
    if (idx >= 2 && idx < FIB_TABLE_16.length) {
      gdSum = (gdSum + FIB_TABLE_16[idx]) | 0;
    } else {
      gdSum = -1;
    }
  }

  normRoots.sort((a, b) => b - a);
  let gdCanonical = true;
  for (let i = 0; i < normRoots.length - 1; i++) {
    if ((normRoots[i] - normRoots[i + 1]) <= 1) {
      gdCanonical = false;
      break;
    }
  }

  const counts = new Int32Array(16);
  let rangeOk = true;
  for (let i = 0; i < normRoots.length; i++) {
    const idx = normRoots[i];
    if (idx < 2 || idx > 14) {
      rangeOk = false;
      break;
    }
    counts[idx] = (counts[idx] + 1) | 0;
  }

  if (rangeOk) {
    let changed = true;
    let guard = 0;
    while (changed && guard < 64) {
      changed = false;
      guard++;
      for (let k = 14; k >= 4; k--) {
        if ((k > 13 && counts[k] > 0) || counts[k] > 1) {
          counts[k] = (counts[k] - 1) | 0;
          counts[k - 1] = (counts[k - 1] + 1) | 0;
          counts[k - 2] = (counts[k - 2] + 1) | 0;
          changed = true;
        }
      }
    }
  }

  let gdMask = 0;
  let projectionValid = rangeOk && counts[14] === 0 && counts[15] === 0;
  if (projectionValid) {
    for (let i = 0; i < ZECK_12_COUNT; i++) {
      const c = counts[i + 2];
      if (c === 1) {
        gdMask |= (1 << i);
      } else if (c !== 0) {
        projectionValid = false;
        break;
      }
    }
  }

  const goldenDorfMatched =
    sum === val &&
    gdSum === val &&
    gdCanonical &&
    projectionValid &&
    gdMask === mask;

  return {
    n: val,
    mask,
    sum,
    noAdjacentOnes,
    goldenDorfMatched,
  };
}
