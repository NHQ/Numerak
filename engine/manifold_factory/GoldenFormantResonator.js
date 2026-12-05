import { symDiv2584, M18 } from './GoldenSequencyFilter.js';

export { M18 };

export const CASSINI_PERIOD = 800800;
export const CASSINI_MODULI = Int32Array.from([47, 25, 13, 89, 233]);
export const COS_Q16_LEN = 647;

export const COS_Q16 = (() => {
  const lut = new Int32Array(COS_Q16_LEN);
  for (let k = 0; k < COS_Q16_LEN; k++) {
    lut[k] = Math.round(M18 * Math.cos((Math.PI * k) / 1292)) | 0;
  }
  lut[0] = M18;
  lut[646] = 0;
  return lut;
})();

const M18_SQUARED = 6677056;
const BIBO_TAP_LIMIT = 10336;

export function cassiniResidues(tick) {
  const t = (((tick | 0) % CASSINI_PERIOD) + CASSINI_PERIOD) % CASSINI_PERIOD;
  const out = new Int32Array(5);
  out[0] = t % 47;
  out[1] = t % 25;
  out[2] = t % 13;
  out[3] = t % 89;
  out[4] = t % 233;
  return out;
}

export function advanceCassiniClock(tick, step = 1) {
  const nextTick = ((((tick | 0) + (step | 0)) % CASSINI_PERIOD) + CASSINI_PERIOD) % CASSINI_PERIOD;
  return {
    tick: nextTick,
    residues: cassiniResidues(nextTick),
  };
}

export function lookupCosSinQ16(phase2584, lut = COS_Q16) {
  const p = (((phase2584 | 0) % M18) + M18) % M18;
  if (p <= 646) {
    return {
      c0: lut[p] | 0,
      s0: lut[646 - p] | 0,
    };
  }
  if (p <= 1292) {
    const q = (p - 646) | 0;
    return {
      c0: (-lut[646 - q]) | 0,
      s0: lut[q] | 0,
    };
  }
  if (p <= 1938) {
    const q = (p - 1292) | 0;
    return {
      c0: (-lut[q]) | 0,
      s0: (-lut[646 - q]) | 0,
    };
  }
  const q = (p - 1938) | 0;
  return {
    c0: lut[646 - q] | 0,
    s0: (-lut[q]) | 0,
  };
}

export function quantizeCoupledCoeffs(phase2584, radius, lut = COS_Q16) {
  const rIn = radius | 0;
  const r = rIn < 0 ? 0 : (rIn > 2583 ? 2583 : rIn);
  const { c0, s0 } = lookupCosSinQ16(phase2584, lut);
  let c_q = symDiv2584(Math.imul(r, c0));
  let s_q = symDiv2584(Math.imul(r, s0));
  const r2 = Math.imul(r, r);
  let clampSteps = 0;

  while (((Math.imul(c_q, c_q) + Math.imul(s_q, s_q)) | 0) > r2 && clampSteps < 2) {
    const ac = c_q < 0 ? (-c_q | 0) : c_q;
    const as = s_q < 0 ? (-s_q | 0) : s_q;
    if (ac >= as) {
      c_q = (c_q > 0 ? c_q - 1 : c_q + 1) | 0;
    } else {
      s_q = (s_q > 0 ? s_q - 1 : s_q + 1) | 0;
    }
    clampSteps = (clampSteps + 1) | 0;
  }

  const normSq = (Math.imul(c_q, c_q) + Math.imul(s_q, s_q)) | 0;
  return {
    c_q,
    s_q,
    clampSteps,
    normSq,
    radius: r,
  };
}

export function createResonatorState(phase2584 = 161, radius = 2400, lut = COS_Q16) {
  const p = (((phase2584 | 0) % M18) + M18) % M18;
  const coeffs = quantizeCoupledCoeffs(p, radius, lut);
  return {
    x_n: 0,
    y_n: 0,
    c_q: coeffs.c_q,
    s_q: coeffs.s_q,
    x_prev1: 0,
    x_prev2: 0,
    phase2584: p,
    radius: coeffs.radius,
    clampSteps: coeffs.clampSteps,
    normSq: coeffs.normSq,
  };
}

export function stepResSS(state, u_n = 0) {
  const xOld = state.x_n | 0;
  const yOld = state.y_n | 0;
  const c_q = state.c_q | 0;
  const s_q = state.c_q !== undefined ? (state.s_q | 0) : 0;
  const u = u_n | 0;

  const xNext = (symDiv2584((Math.imul(c_q, xOld) - Math.imul(s_q, yOld)) | 0) + u) | 0;
  const yNext = symDiv2584((Math.imul(s_q, xOld) + Math.imul(c_q, yOld)) | 0);

  state.x_prev2 = state.x_prev1 | 0;
  state.x_prev1 = xOld;
  state.x_n = xNext;
  state.y_n = yNext;
  return state;
}

export function resonatorEnergy(state) {
  const x = BigInt(state.x_n | 0);
  const y = BigInt(state.y_n | 0);
  return x * x + y * y;
}

export function applyTopologyAWalshCoupler(v0, v1, v2, v3) {
  const x0 = v0 | 0;
  const x1 = v1 | 0;
  const x2 = v2 | 0;
  const x3 = v3 | 0;
  const out = new Int32Array(4);
  out[0] = symDiv2584(Math.imul(1292, (x0 + x1 + x2 + x3) | 0));
  out[1] = symDiv2584(Math.imul(1292, (x0 - x1 + x2 - x3) | 0));
  out[2] = symDiv2584(Math.imul(1292, (x0 + x1 - x2 - x3) | 0));
  out[3] = symDiv2584(Math.imul(1292, (x0 - x1 - x2 + x3) | 0));
  return out;
}

export function clampHurwitzCoupler(ruCos, ruSin) {
  let c = ruCos | 0;
  let s = ruSin | 0;
  if (c > M18) c = M18;
  else if (c < -M18) c = -M18;
  if (s > M18) s = M18;
  else if (s < -M18) s = -M18;

  let clampSteps = 0;
  while (((Math.imul(c, c) + Math.imul(s, s)) | 0) > M18_SQUARED && clampSteps < 2) {
    const ac = c < 0 ? (-c | 0) : c;
    const as = s < 0 ? (-s | 0) : s;
    if (ac >= as) {
      c = (c > 0 ? c - 1 : c + 1) | 0;
    } else {
      s = (s > 0 ? s - 1 : s + 1) | 0;
    }
    clampSteps = (clampSteps + 1) | 0;
  }

  return {
    ruCos: c,
    ruSin: s,
    clampSteps,
  };
}

export function applyTopologyBHurwitzCoupler(v0, v1, v2, v3, ruCos, ruSin) {
  const x0 = v0 | 0;
  const x1 = v1 | 0;
  const x2 = v2 | 0;
  const x3 = v3 | 0;
  const { ruCos: c, ruSin: s } = clampHurwitzCoupler(ruCos, ruSin);
  const out = new Int32Array(4);
  out[0] = symDiv2584((Math.imul(c, x0) - Math.imul(s, x1)) | 0);
  out[1] = symDiv2584((Math.imul(s, x0) + Math.imul(c, x1)) | 0);
  out[2] = symDiv2584((Math.imul(c, x2) - Math.imul(s, x3)) | 0);
  out[3] = symDiv2584((Math.imul(s, x2) + Math.imul(c, x3)) | 0);
  return out;
}

export function applyGuardedBiquadOrFir(
  x_n,
  x_prev1,
  x_prev2,
  u_n,
  u_prev1,
  u_prev2,
  b0,
  b1,
  b2,
  radius,
  forceFir = false
) {
  const ib0 = b0 | 0;
  const ib1 = b1 | 0;
  const ib2 = b2 | 0;
  const ab0 = ib0 < 0 ? -ib0 : ib0;
  const ab1 = ib1 < 0 ? -ib1 : ib1;
  const ab2 = ib2 < 0 ? -ib2 : ib2;
  const biboExceeded = (ab0 + ab1 + ab2) > BIBO_TAP_LIMIT;
  const radiusZero = (radius | 0) <= 0;
  const force = Boolean(forceFir);
  const guardFlags = (biboExceeded ? 1 : 0) | ((radiusZero || force) ? 2 : 0);

  if (biboExceeded || radiusZero || force) {
    const fb0 = ib0 < -M18 ? -M18 : (ib0 > M18 ? M18 : ib0);
    const fb1 = ib1 < -M18 ? -M18 : (ib1 > M18 ? M18 : ib1);
    const fb2 = ib2 < -M18 ? -M18 : (ib2 > M18 ? M18 : ib2);
    const accFir = (
      Math.imul(fb0, u_n | 0) +
      Math.imul(fb1, u_prev1 | 0) +
      Math.imul(fb2, u_prev2 | 0)
    ) | 0;
    return {
      output: symDiv2584(accFir),
      guardFlags,
      usedFirFallback: true,
    };
  }

  const accBq = (
    Math.imul(ib0, x_n | 0) +
    Math.imul(ib1, x_prev1 | 0) +
    Math.imul(ib2, x_prev2 | 0)
  ) | 0;
  return {
    output: symDiv2584(accBq),
    guardFlags,
    usedFirFallback: false,
  };
}

export function stepLtvLiouvilleWebsterSweep(alpha, dAlpha, basePhase, radius, lut = COS_Q16) {
  const rawAlpha = ((alpha | 0) + (dAlpha | 0)) | 0;
  const nextAlpha = rawAlpha < 0 ? 0 : (rawAlpha > 2583 ? 2583 : rawAlpha);
  const phaseOffset = symDiv2584(Math.imul(nextAlpha, 646));
  const phaseEff = ((((basePhase | 0) + phaseOffset) % M18) + M18) % M18;
  const rCap = (2583 - symDiv2584(Math.imul(nextAlpha, 64))) | 0;
  const rPos = (radius | 0) < 0 ? 0 : (radius | 0);
  const rEff = rPos < rCap ? rPos : rCap;
  const coeffs = quantizeCoupledCoeffs(phaseEff, rEff, lut);

  return {
    alpha: nextAlpha,
    phaseEff,
    rEff,
    c_q: coeffs.c_q,
    s_q: coeffs.s_q,
    clampSteps: coeffs.clampSteps,
  };
}
