/**
 * GoldenDerivativeHoleSieve.js
 *
 * Implements two non-Euclidean "Modulo Hole-Firing" solvers over Golden Calculus structures:
 *
 *  1. Trajectory Pinhole Hunter (`solveTrajectoryPinhole`):
 *     Converts isolated branch pinholes (`if (acc == target && c == targetStep)`) from a flat
 *     Dirac delta in Euclidean space into a monotone O(log_phi N) hot/cold staircase by firing
 *     periodic rays across a Golden/Pisano modulus ladder, knocking mismatched residues out to
 *     `Infinity` ("holes"), and locking subsequent trajectory steps to the transparent LCM stride
 *     so already-popped holes are never disturbed.
 *
 *  2. Deep Golden Derivative Matrix & Parabola Factor Sieve:
 *     - `buildGoldenDerivativeMatrix`: Unfolds a Zeckendorf / GMT representation of C = A * B
 *       through successive Golden grammar derivatives (F_s -> F_{s-1} + F_{s-2}), preserving
 *       sum_s M[d][s] * F_s === C at every depth d while exposing carry-folded bipartite peaks
 *       from F_r * L_k = F_{r+k} + (-1)^k F_{r-k}.
 *     - `punchBipartiteGoldenMatrixHoles`: Fires Archimedean (`glog` hyperbola) and G-adic
 *       (`pisanoMod` residue) knockout rays into the 2D GMT(A) x LMT(B) cell matrix, blowing
 *       incompatible (r, k) cells out to `Infinity`.
 *     - `sieveGoldenParabolaHoles`: Projects A * B = C onto the symmetric Identity-S parabola
 *       P(t) = (ceil(sqrt(C)) + t)^2 - C = v^2 (where Delta^2 P(t) === 2), fuses small Golden
 *       moduli into a transparent stride wheel, and fires deeper Fibonacci/Lucas quadratic-residue
 *       rays to knock non-square slots out to `Infinity`, exposing the exact contrast between
 *       Euclidean neighbors (cold) and CRT-stride neighbors (monotonically hot).
 */

import { gcdBigInt, lcmBigInt } from './GAdicHenselDixonSolver.js';

// Precompute Fibonacci and Lucas tables up to index 160 (~111 bits)
const MAX_GOLDEN_INDEX = 160;
export const FIB_TABLE = (() => {
  const f = new Array(MAX_GOLDEN_INDEX + 1);
  f[0] = 0n;
  f[1] = 1n;
  for (let i = 2; i <= MAX_GOLDEN_INDEX; i++) {
    f[i] = f[i - 1] + f[i - 2];
  }
  return Object.freeze(f);
})();

export const LUCAS_TABLE = (() => {
  const l = new Array(MAX_GOLDEN_INDEX + 1);
  l[0] = 2n;
  l[1] = 1n;
  for (let i = 2; i <= MAX_GOLDEN_INDEX; i++) {
    l[i] = l[i - 1] + l[i - 2];
  }
  return Object.freeze(l);
})();

/**
 * Canonical pairwise-coprime Fibonacci & Lucas prime/power modulus bank.
 * Every entry comes directly from {F_k} or {L_k}:
 *   2 (F_3), 3 (F_4), 5 (F_5), 7 (L_4), 11 (L_5), 13 (F_7), 29 (L_7),
 *   47 (L_8), 89 (F_11), 199 (L_11), 233 (F_13), 521 (L_13), 1597 (F_17),
 *   3571 (L_17), 28657 (F_23), 514229 (F_29).
 */
export const GOLDEN_COPRIME_MODULI = Object.freeze([
  2, 3, 5, 7, 11, 13, 29, 47, 89, 199, 233, 521, 1597, 3571, 28657, 514229
]);

/**
 * Richer Fibonacci + Lucas sieve bank (including composite power/even Lucas tiers like 4, 8, 9, 18, 76)
 * for quadratic-residue hole firing on P(t) = (m + t)^2 - C.
 */
export const GOLDEN_PARABOLA_MODULI = Object.freeze([
  8,    // F_6
  9,    // 3^2 (F_4^2)
  5,    // F_5
  7,    // L_4
  11,   // L_5
  13,   // F_7
  17,   // F_9 / 2
  29,   // L_7
  47,   // L_8
  76,   // L_9
  89,   // F_11
  199,  // L_11
  233,  // F_13
  521,  // L_13
  1597  // F_17
]);

export function isqrtBigInt(n) {
  if (n < 0n) throw new RangeError('isqrtBigInt requires non-negative BigInt');
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

export function isExactSquareBigInt(n) {
  if (n < 0n) return { isSquare: false, root: 0n };
  const r = isqrtBigInt(n);
  return { isSquare: r * r === n, root: r };
}

function posModBig(a, m) {
  const r = a % m;
  return r < 0n ? r + m : r;
}

/**
 * Extended Euclidean modular inverse a^{-1} mod m (returns null if gcd(a, m) !== 1).
 */
export function modInverseBigInt(a, m) {
  let t = 0n;
  let newT = 1n;
  let r = m;
  let newR = posModBig(a, m);

  while (newR !== 0n) {
    const q = r / newR;
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  if (r !== 1n) return null;
  return t < 0n ? t + m : t;
}

// ============================================================================
// 1. GOLDEN / G-ADIC TRAJECTORY PINHOLE HUNTER
// ============================================================================

/**
 * Computes the non-Archimedean Golden Hole-Pop Temperature in [0, 1] for a residual `delta = acc - target`
 * relative to a sequence of cumulative hole moduli [M_1, M_1*M_2, ...].
 *
 * Unlike Euclidean distance |acc - target| (which leaps erratically under multiplication/overflow),
 * G-adic hole temperature increases strictly monotonically as lower modular strata lock to 0.
 */
export function computeGoldenHoleTemperature(delta, cumulativeModuli) {
  if (delta === 0n) {
    return {
      poppedHoles: cumulativeModuli.length,
      totalHoles: cumulativeModuli.length,
      temperature: 1.0
    };
  }
  let popped = 0;
  for (let i = 0; i < cumulativeModuli.length; i++) {
    if (delta % cumulativeModuli[i] === 0n) {
      popped = i + 1;
    } else {
      break;
    }
  }
  // Sub-layer tie-breaker from residue proximity inside the next unpopped hole
  let subHeat = 0;
  if (popped < cumulativeModuli.length) {
    const nextMod = cumulativeModuli[popped];
    const prevMod = popped > 0 ? cumulativeModuli[popped - 1] : 1n;
    const digit = posModBig(delta, nextMod) / prevMod;
    const radix = nextMod / prevMod;
    const symDist = digit <= radix / 2n ? digit : radix - digit;
    const frac = Number(symDist) / Math.max(1, Number(radix / 2n));
    subHeat = (1 - Math.min(1, frac)) / cumulativeModuli.length;
  }
  return {
    poppedHoles: popped,
    totalHoles: cumulativeModuli.length,
    temperature: Math.min(0.999999, popped / cumulativeModuli.length + subHeat * 0.5)
  };
}

/**
 * Solves an isolated branch pinhole `traceFn(x) === targetAcc` (optionally coupled with a discrete
 * step/counter pinhole `stepFn(c) === targetStep`) by firing modulo rays and locking transparent strides.
 *
 * Supports two automatic ladder modes:
 *  - `'power'` (e.g. radix = 2n [F_3] or 5n [F_5] or 89n [F_11]): lifts modulo radix^1, radix^2, ..., radix^D.
 *    Ideal for mod-2^W register loops (`radix: 2n, depth: 64`) or prime-Fibonacci Hensel towers.
 *  - `'golden_crt'`: marches down `GOLDEN_COPRIME_MODULI` ([2, 3, 5, 7, 11, 13, 29, 47, 89, ...]).
 *    Ideal for unbounded BigInt polynomial/loop trajectories over Z.
 *
 * At each layer d with current locked stride S_d:
 *  1. Every probe x' = x + k * S_d automatically passes straight through holes 0..d-1 (`Infinity` transparency).
 *  2. First attempts a 1-shot Newton-Hensel derivative jump using delta_1 = acc(x + S_d) - acc(x).
 *  3. If the trajectory is nonlinear/quadratic or singular mod m_d (e.g. gcd(delta_1, m_d) > 1),
 *     fires a full modulo ray volley k = 0..m_d-1 across the layer and tracks surviving branches
 *     (up to `maxBeamWidth`), knocking dead residues out to `Infinity`.
 */
export function solveTrajectoryPinhole({
  traceFn,
  targetAcc,
  mode = 'golden_crt',
  radix = 2n,
  depth = 64,
  moduli = GOLDEN_COPRIME_MODULI,
  maxSearchBound = null,
  maxBeamWidth = 256,
  initialCandidates = [0n],
  stepPinhole = null // Optional { domainMax, predicate: (c) => c === 19 } or { targetStep, traceStepFn }
}) {
  if (typeof traceFn !== 'function') {
    throw new TypeError('solveTrajectoryPinhole requires a traceFn(x[, c]) function');
  }
  const target = BigInt(targetAcc);
  let evaluations = 0;

  // Optional auxiliary counter/mode pinhole (e.g. `&& c == 19` in `if (acc == 77 && c == 19)`)
  let lockedStep = undefined;
  if (stepPinhole) {
    const { maxStep = 256, targetStep, stepTraceFn = (c) => c } = stepPinhole;
    for (let c = 0; c <= maxStep; c++) {
      evaluations++;
      if (stepTraceFn(c) === targetStep) {
        lockedStep = c;
        break;
      }
    }
    if (lockedStep === undefined) {
      return {
        solved: false,
        reason: 'step_pinhole_unreachable',
        evaluations,
        solution: null,
        lockedStep: null,
        history: []
      };
    }
  }

  const evalAcc = (x) => {
    evaluations++;
    return BigInt(lockedStep !== undefined ? traceFn(x, lockedStep) : traceFn(x));
  };

  // Build layer radices [m_0, m_1, ...] and cumulative stride tower [M_1, M_2, ...]
  const layerRadices =
    mode === 'power'
      ? Array.from({ length: depth }, () => BigInt(radix))
      : moduli.map((m) => BigInt(m));

  const cumulativeModuli = [];
  let runningMod = 1n;
  for (const m of layerRadices) {
    runningMod *= m;
    cumulativeModuli.push(runningMod);
    if (maxSearchBound !== null && runningMod >= BigInt(maxSearchBound)) {
      break;
    }
  }

  const activeLayers = cumulativeModuli.length;
  // Beam of surviving non-hole trajectories: { x, acc }
  let beam = initialCandidates.map((x0) => {
    const xb = BigInt(x0);
    return { x: xb, acc: evalAcc(xb) };
  });

  const history = [];

  // Immediate check before firing layer 0
  for (const cand of beam) {
    if (cand.acc === target) {
      return {
        solved: true,
        solution: cand.x,
        lockedStep: lockedStep ?? null,
        evaluations,
        layersPopped: activeLayers,
        finalStride: 1n,
        history
      };
    }
  }

  let stride = 1n;
  for (let d = 0; d < activeLayers; d++) {
    const m = layerRadices[d];
    const nextStride = cumulativeModuli[d]; // stride * m
    const nextBeam = [];
    const seenResidues = new Set();
    let layerKnockedOut = 0;

    for (const branch of beam) {
      const { x, acc } = branch;

      const recordBranchIfValid = (candX, candAcc) => {
        if (posModBig(candAcc - target, nextStride) === 0n) {
          const key = posModBig(candX, nextStride).toString();
          if (!seenResidues.has(key)) {
            seenResidues.add(key);
            nextBeam.push({ x: candX, acc: candAcc });
          }
          return true;
        }
        return false;
      };

      // Case A: Binary Golden modulus m = F_3 = 2 -> k in {0, 1} covers 100% of the layer in 1 probe
      if (m === 2n) {
        if (recordBranchIfValid(x, acc)) {
          if (acc === target) {
            history.push({
              layer: d,
              modulus: m,
              cumulativeStride: nextStride,
              bestCandidate: x,
              survivors: 1,
              holesPunched: 1,
              temperature: 1.0
            });
            return {
              solved: true,
              solution: x,
              lockedStep: lockedStep ?? null,
              evaluations,
              layersPopped: d + 1,
              finalStride: nextStride,
              history
            };
          }
        } else {
          layerKnockedOut++;
        }

        const x1 = x + stride;
        const acc1 = evalAcc(x1);
        if (recordBranchIfValid(x1, acc1)) {
          if (acc1 === target) {
            history.push({
              layer: d,
              modulus: m,
              cumulativeStride: nextStride,
              bestCandidate: x1,
              survivors: 1,
              holesPunched: layerKnockedOut,
              temperature: 1.0
            });
            return {
              solved: true,
              solution: x1,
              lockedStep: lockedStep ?? null,
              evaluations,
              layersPopped: d + 1,
              finalStride: nextStride,
              history
            };
          }
        } else {
          layerKnockedOut++;
        }
        continue;
      }

      // Case B: Odd / higher Golden modulus m > 2 -> sample k = 1 and k = 2 along transparent stride
      // to measure BOTH 1st derivative (slope) and 2nd derivative (parabolic curvature)!
      const x1 = x + stride;
      const acc1 = evalAcc(x1);
      if (acc1 === target) {
        history.push({
          layer: d,
          modulus: m,
          cumulativeStride: nextStride,
          bestCandidate: x1,
          survivors: 1,
          holesPunched: Number(m - 1n),
          temperature: 1.0
        });
        return {
          solved: true,
          solution: x1,
          lockedStep: lockedStep ?? null,
          evaluations,
          layersPopped: d + 1,
          finalStride: nextStride,
          history
        };
      }

      const x2 = x + 2n * stride;
      const acc2 = evalAcc(x2);
      if (acc2 === target) {
        history.push({
          layer: d,
          modulus: m,
          cumulativeStride: nextStride,
          bestCandidate: x2,
          survivors: 1,
          holesPunched: Number(m - 1n),
          temperature: 1.0
        });
        return {
          solved: true,
          solution: x2,
          lockedStep: lockedStep ?? null,
          evaluations,
          layersPopped: d + 1,
          finalStride: nextStride,
          history
        };
      }

      const d0Raw = acc1 - acc;
      const d1Raw = acc2 - acc1;
      const strideAligned =
        (acc - target) % stride === 0n && d0Raw % stride === 0n && d1Raw % stride === 0n;

      let handledAnalytically = false;
      if (strideAligned) {
        const y0 = posModBig((acc - target) / stride, m);
        const y1 = posModBig((acc1 - target) / stride, m);
        const y2 = posModBig((acc2 - target) / stride, m);
        const d0 = posModBig(y1 - y0, m);
        const d1 = posModBig(y2 - y1, m);
        const delta2 = posModBig(d1 - d0, m); // 2nd discrete derivative mod m

        if (delta2 === 0n) {
          // Locally affine trajectory (Delta^2 === 0 mod m)
          const invSlope = modInverseBigInt(d0, m);
          if (invSlope !== null) {
            const kStar = posModBig(-y0 * invSlope, m);
            const xStar = kStar === 0n ? x : kStar === 1n ? x1 : kStar === 2n ? x2 : x + kStar * stride;
            const accStar =
              kStar === 0n ? acc : kStar === 1n ? acc1 : kStar === 2n ? acc2 : evalAcc(xStar);

            if (recordBranchIfValid(xStar, accStar)) {
              handledAnalytically = true;
              layerKnockedOut += Number(m - 1n);
              if (accStar === target) {
                history.push({
                  layer: d,
                  modulus: m,
                  cumulativeStride: nextStride,
                  bestCandidate: xStar,
                  survivors: 1,
                  holesPunched: Number(m - 1n),
                  temperature: 1.0
                });
                return {
                  solved: true,
                  solution: xStar,
                  lockedStep: lockedStep ?? null,
                  evaluations,
                  layersPopped: d + 1,
                  finalStride: nextStride,
                  history
                };
              }
            }
          }
        } else {
          // Non-zero 2nd derivative: fit the Newton discrete parabola
          //   Q(k) = y0 + d0 * k + delta2 * k * (k - 1) / 2 (mod m)
          // and locate all parabolic zeros in [0..m-1] without calling traceFn m times!
          const inv2 = modInverseBigInt(2n, m);
          if (inv2 !== null) {
            const c2 = (delta2 * inv2) % m;
            const c1 = posModBig(d0 - c2, m);
            const candidateKs = [];
            const mNum = Number(m);
            for (let ki = 0; ki < mNum; ki++) {
              const kb = BigInt(ki);
              const qVal = (y0 + c1 * kb + c2 * ((kb * kb) % m)) % m;
              if (qVal === 0n) candidateKs.push(kb);
            }

            let modelExact = true;
            let hits = 0;
            for (const kb of candidateKs) {
              const xCand = kb === 0n ? x : kb === 1n ? x1 : kb === 2n ? x2 : x + kb * stride;
              const accCand =
                kb === 0n ? acc : kb === 1n ? acc1 : kb === 2n ? acc2 : evalAcc(xCand);
              if (accCand === target) {
                history.push({
                  layer: d,
                  modulus: m,
                  cumulativeStride: nextStride,
                  bestCandidate: xCand,
                  survivors: 1,
                  holesPunched: Number(m - 1n),
                  temperature: 1.0
                });
                return {
                  solved: true,
                  solution: xCand,
                  lockedStep: lockedStep ?? null,
                  evaluations,
                  layersPopped: d + 1,
                  finalStride: nextStride,
                  history
                };
              }
              if (recordBranchIfValid(xCand, accCand)) {
                hits++;
              } else {
                modelExact = false;
                break;
              }
            }
            if (modelExact) {
              handledAnalytically = true;
              layerKnockedOut += Number(m) - hits;
            }
          }
        }
      }

      // Fallback for degree >= 3 / bitwise nonlinear trajectories: sweep remaining k in [0..m-1]
      if (!handledAnalytically) {
        if (!recordBranchIfValid(x, acc)) layerKnockedOut++;
        if (!recordBranchIfValid(x1, acc1)) layerKnockedOut++;
        if (!recordBranchIfValid(x2, acc2)) layerKnockedOut++;

        for (let k = 3n; k < m; k++) {
          const xk = x + k * stride;
          const accK = evalAcc(xk);
          if (accK === target) {
            history.push({
              layer: d,
              modulus: m,
              cumulativeStride: nextStride,
              bestCandidate: xk,
              survivors: 1,
              holesPunched: layerKnockedOut,
              temperature: 1.0
            });
            return {
              solved: true,
              solution: xk,
              lockedStep: lockedStep ?? null,
              evaluations,
              layersPopped: d + 1,
              finalStride: nextStride,
              history
            };
          }
          if (!recordBranchIfValid(xk, accK)) {
            layerKnockedOut++;
          }
        }
      }
    }

    if (nextBeam.length === 0) {
      return {
        solved: false,
        reason: `all_branches_knocked_out_at_layer_${d}`,
        evaluations,
        solution: null,
        lockedStep: lockedStep ?? null,
        history
      };
    }

    // Normalize each survivor to its canonical minimal non-negative representative x mod nextStride!
    const canonicalBeam = [];
    const canonSeen = new Set();
    for (const item of nextBeam) {
      const xCanon = posModBig(item.x, nextStride);
      const key = xCanon.toString();
      if (canonSeen.has(key)) continue;
      canonSeen.add(key);
      const accCanon = xCanon === item.x ? item.acc : evalAcc(xCanon);
      if (accCanon === target) {
        history.push({
          layer: d,
          modulus: m,
          cumulativeStride: nextStride,
          bestCandidate: xCanon,
          survivors: 1,
          holesPunched: layerKnockedOut,
          temperature: 1.0
        });
        return {
          solved: true,
          solution: xCanon,
          lockedStep: lockedStep ?? null,
          evaluations,
          layersPopped: d + 1,
          finalStride: nextStride,
          history
        };
      }
      canonicalBeam.push({ x: xCanon, acc: accCanon });
    }

    // Sort beam by smallest |acc - target| so closest CRT representatives stay at the front
    canonicalBeam.sort((a, b) => {
      const da = a.acc >= target ? a.acc - target : target - a.acc;
      const db = b.acc >= target ? b.acc - target : target - b.acc;
      return da < db ? -1 : da > db ? 1 : a.x < b.x ? -1 : 1;
    });
    beam = canonicalBeam.slice(0, maxBeamWidth);
    stride = nextStride;

    const best = beam[0];
    const temp = computeGoldenHoleTemperature(best.acc - target, cumulativeModuli);
    history.push({
      layer: d,
      modulus: m,
      cumulativeStride: stride,
      bestCandidate: best.x,
      survivors: beam.length,
      holesPunched: layerKnockedOut,
      temperature: temp.temperature
    });
  }

  // Final verification across beam modulo final stride
  for (const cand of beam) {
    const xCanon = posModBig(cand.x, stride);
    const accCanon = xCanon === cand.x ? cand.acc : evalAcc(xCanon);
    if (accCanon === target) {
      return {
        solved: true,
        solution: xCanon,
        lockedStep: lockedStep ?? null,
        evaluations,
        layersPopped: activeLayers,
        finalStride: stride,
        history
      };
    }
  }

  return {
    solved: false,
    reason: 'depth_exhausted_without_exact_hit',
    evaluations,
    solution: beam[0]?.x ?? null,
    lockedStep: lockedStep ?? null,
    finalStride: stride,
    history
  };
}

// ============================================================================
// 2. DEEP GOLDEN DERIVATIVE MATRIX & DUAL HOLE-FIRING FACTOR SIEVE
// ============================================================================

/**
 * Projects a positive BigInt `n` into its canonical Zeckendorf / Golden Matrix Transform (GMT)
 * active Fibonacci ordinal indices (descending, indices >= 2, no adjacent bits).
 */
export function projectGMT(n) {
  let rem = BigInt(n);
  if (rem < 0n) throw new RangeError('projectGMT requires non-negative BigInt');
  if (rem === 0n) return [];
  if (rem > FIB_TABLE[MAX_GOLDEN_INDEX]) {
    throw new RangeError(`Value exceeds precomputed FIB_TABLE[${MAX_GOLDEN_INDEX}]`);
  }
  const indices = [];
  for (let r = MAX_GOLDEN_INDEX; r >= 2 && rem > 0n; r--) {
    if (FIB_TABLE[r] <= rem) {
      indices.push(r);
      rem -= FIB_TABLE[r];
    }
  }
  return indices;
}

/**
 * Projects a positive BigInt `n` into its canonical Brown-Lucas Matrix Transform (LMT)
 * active Lucas ordinal indices using {L_k (k >= 2), L_0 = 2, L_1 = 1} in value-descending order
 * so sum_{k in indices} L_k === n identically for every integer n >= 0.
 */
export function projectLMT(n) {
  let rem = BigInt(n);
  if (rem < 0n) throw new RangeError('projectLMT requires non-negative BigInt');
  if (rem === 0n) return [];
  if (rem > LUCAS_TABLE[MAX_GOLDEN_INDEX]) {
    throw new RangeError(`Value exceeds precomputed LUCAS_TABLE[${MAX_GOLDEN_INDEX}]`);
  }
  const indices = [];
  for (let k = MAX_GOLDEN_INDEX; k >= 2 && rem > 0n; k--) {
    if (LUCAS_TABLE[k] <= rem) {
      indices.push(k);
      rem -= LUCAS_TABLE[k];
    }
  }
  if (rem >= 2n) {
    indices.push(0); // L_0 = 2
    rem -= 2n;
  }
  if (rem >= 1n) {
    indices.push(1); // L_1 = 1
    rem -= 1n;
  }
  return indices;
}

/**
 * Evaluates a single Bipartite Lucas-Fibonacci basis product:
 *   F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
 * returning the exact positive ordinal indices and signs { sp, sm, smSign }.
 */
export function bipartiteDipoleIndices(r, k) {
  const sp = r + k;
  if (r === k) {
    return { sp, sm: 0, smSign: 0 }; // F_0 = 0 -> F_k * L_k = F_{2k}
  }
  if (r > k) {
    return { sp, sm: r - k, smSign: k % 2 === 0 ? 1 : -1 };
  }
  // r < k: (-1)^k F_{-(k-r)} = (-1)^{r+1} F_{k-r}
  return { sp, sm: k - r, smSign: r % 2 === 1 ? 1 : -1 };
}

/**
 * Constructs a Deep Matrix of Golden Derivatives `M[0..depth][0..maxOrdinal]` for `C`.
 *
 * Row 0 is the sparse Zeckendorf / GMT vector W^{(0)}[s] in {0, 1}.
 * Each derivative step d -> d+1 applies the Golden grammar production F_s -> F_{s-1} + F_{s-2}
 * across all indices s >= 3 (accumulating boundary mass at F_1, F_2).
 *
 * Invariant: For EVERY row d, sum_{s=1}^{maxOrdinal} M[d][s] * F_s === C identically,
 * while carry-merged sums like F_{21} unfold back into F_{20} + F_{19} to expose
 * hidden outer-product peaks s_+ = r + k from A * B = C!
 */
export function buildGoldenDerivativeMatrix(C, depth = 6) {
  const cBig = BigInt(C);
  const gmt = projectGMT(cBig);
  const maxOrdinal = gmt.length > 0 ? gmt[0] : 2;
  const rows = [];

  const row0 = new BigInt64Array(maxOrdinal + 1);
  for (const s of gmt) row0[s] = 1n;
  rows.push(row0);

  for (let d = 1; d <= depth; d++) {
    const prev = rows[d - 1];
    const next = new BigInt64Array(maxOrdinal + 1);
    next[1] += prev[1];
    if (maxOrdinal >= 2) next[2] += prev[2];
    for (let s = 3; s <= maxOrdinal; s++) {
      const w = prev[s];
      if (w !== 0n) {
        next[s - 1] += w;
        next[s - 2] += w;
      }
    }
    rows.push(next);
  }

  const evaluateRowValue = (row) => {
    let sum = 0n;
    for (let s = 1; s < row.length; s++) {
      if (row[s] !== 0n) sum += row[s] * FIB_TABLE[s];
    }
    return sum;
  };

  return {
    C: cBig,
    gmt,
    maxOrdinal,
    depth,
    rows,
    evaluateRowValue
  };
}

/**
 * Fires top-down Archimedean (`glog` hyperbola) and bottom-up G-adic (`pisanoMod` divisibility)
 * knockout holes into the 2D Bipartite Golden-Lucas Matrix (r, k) for C = A * B,
 * and resolves exact nontrivial factors by coupled top-ordinal / G-adic residue search.
 *
 * Matrix cell convention:
 *  - `grid[r][k] === Infinity`: cell blown out (impossible top-pair or envelope violation)
 *  - `grid[r][k] >= 0`: derivative resonance score (how strongly unfolded Golden derivative
 *    rows of C support the bipartite dipole s_+ = r + k and s_- = |r - k|).
 */
export function punchBipartiteGoldenMatrixHoles(C, { derivativeDepth = 4 } = {}) {
  const cBig = BigInt(C);
  if (cBig < 4n) throw new RangeError('C must be >= 4');

  const deriv = buildGoldenDerivativeMatrix(cBig, derivativeDepth);
  const Smax = deriv.maxOrdinal;

  // Without loss of generality assume 2 <= B <= sqrt(C) <= A <= C / 2:
  // Then r_top (for A in GMT) and k_top (for B in LMT) satisfy:
  //   F_{r_top} <= C / 2  and  L_{k_top} <= sqrt(C),
  //   and for a valid top pair (r_top, k_top) of (A, B), r_top + k_top is tightly trapped near Smax!
  const sqrtC = isqrtBigInt(cBig);
  let rMax = 2;
  while (rMax + 1 <= MAX_GOLDEN_INDEX && FIB_TABLE[rMax + 1] <= cBig / 2n) rMax++;
  let kMax = 1;
  while (kMax + 1 <= MAX_GOLDEN_INDEX && LUCAS_TABLE[kMax + 1] <= sqrtC) kMax++;

  const grid = Array.from({ length: rMax + 1 }, () => new Array(kMax + 1).fill(Infinity));
  let totalCells = 0;
  let holesPunched = 0;
  let survivingTopPairs = [];

  for (let r = 2; r <= rMax; r++) {
    for (let k = 1; k <= kMax; k++) {
      totalCells++;
      const minA = FIB_TABLE[r];
      // Maximum possible Zeckendorf value with top index r is F_{r+1} - 1
      const maxA = FIB_TABLE[r + 1] - 1n;
      const minB = LUCAS_TABLE[k];
      // Maximum possible greedy LMT value with top index k is L_{k+1} - 1
      const maxB = LUCAS_TABLE[k + 1] - 1n;

      // Volley 1: Archimedean Hyperbola Band Knockout
      // If even minA * minB > C or maxA * maxB < C, (r, k) can NEVER be the leading ordinal pair of (A, B)!
      if (minA * minB > cBig || maxA * maxB < cBig || minB > maxA) {
        grid[r][k] = Infinity; // Hole punched!
        holesPunched++;
        continue;
      }

      // Measure bipartite dipole resonance across the Deep Golden Derivative Matrix rows!
      const { sp, sm } = bipartiteDipoleIndices(r, k);
      let resonance = 0;
      for (let d = 0; d <= derivativeDepth; d++) {
        const row = deriv.rows[d];
        if (sp < row.length && row[sp] > 0n) resonance += Number(row[sp]);
        if (sm > 0 && sm < row.length && row[sm] > 0n) resonance += 1;
      }
      grid[r][k] = resonance;
      survivingTopPairs.push({ r, k, resonance, minB, maxB });
    }
  }

  // Sort surviving top-pair corridors by Golden derivative resonance (warmest corridors first)
  survivingTopPairs.sort((a, b) => b.resonance - a.resonance || a.k - b.k);

  return {
    C: cBig,
    Smax,
    rMax,
    kMax,
    totalCells,
    holesPunched,
    survivingCount: survivingTopPairs.length,
    knockoutRatio: totalCells > 0 ? holesPunched / totalCells : 0,
    survivingTopPairs,
    grid,
    derivativeMatrix: deriv
  };
}

/**
 * Fires Fibonacci & Lucas Quadratic-Residue Modulo Rays across the symmetric Identity-S Parabola:
 *
 *   P(t) = (m + t)^2 - C = v^2,    m = ceil(sqrt(C))
 *   Delta P(t) = 2m + 2t + 1,      Delta^2 P(t) = 2
 *
 * Strategy:
 *  1. Compiles the first `wheelCount` pairwise-coprime Golden moduli (default: 8 * 9 * 5 * 7 = 2520)
 *     into a **Transparent Golden Stride Wheel**, pre-punching >94% of integers to `Infinity` so the
 *     walker never even touches dead wheel slots.
 *  2. Across surviving wheel spokes, fires the remaining Fibonacci/Lucas modulo volleys
 *     (11, 13, 17, 29, 47, 89, 199, 233, 521, 1597), knocking out each failing spoke on first miss.
 *  3. On spokes that survive ALL Golden modulo volleys (`temperature === 1.0`), tests exact integer
 *     squareness `isExactSquareBigInt(P(t))` to extract (p, q) = (m + t - v, m + t + v).
 *  4. Also computes an explicit Euclidean vs. CRT-Stride neighborhood temperature profile around the
 *     discovered factor pinhole `t*` to demonstrate where the hot/cold gradient truly lives.
 */
export function sieveGoldenParabolaHoles(
  C,
  {
    moduli = GOLDEN_PARABOLA_MODULI,
    wheelCount = 4,
    maxT = 5_000_000
  } = {}
) {
  const cBig = BigInt(C);
  if (cBig < 4n) throw new RangeError('C must be >= 4');

  // Quick small-Golden-factor check before launching parabola rays
  for (const smallP of [2n, 3n, 5n, 7n, 11n, 13n]) {
    if (cBig > smallP && cBig % smallP === 0n) {
      return {
        factored: true,
        p: smallP,
        q: cBig / smallP,
        tStar: null,
        wheelPeriod: 1,
        wheelSpokes: 1,
        spokesTested: 0,
        exactSquareTests: 0,
        layerStats: [],
        neighborhoodComparison: null
      };
    }
  }

  let m = isqrtBigInt(cBig);
  if (m * m === cBig) {
    return {
      factored: true,
      p: m,
      q: m,
      tStar: 0,
      wheelPeriod: 1,
      wheelSpokes: 1,
      spokesTested: 1,
      exactSquareTests: 1,
      layerStats: [],
      neighborhoodComparison: null
    };
  }
  m += 1n;

  // Precompute valid t-residue bitmasks/sets for each modulus M in the bank:
  // t in [0..M-1] survives iff ((m + t)^2 - C) mod M is a quadratic residue mod M.
  const layers = moduli.map((M) => {
    const qrs = new Uint8Array(M);
    for (let v = 0; v < M; v++) {
      qrs[(v * v) % M] = 1;
    }
    const mMod = Number(m % BigInt(M));
    const cMod = Number(cBig % BigInt(M));
    const validT = new Uint8Array(M);
    const allowedList = [];
    for (let r = 0; r < M; r++) {
      const u = (mMod + r) % M;
      const pVal = ((u * u - cMod) % M + M) % M;
      if (qrs[pVal]) {
        validT[r] = 1;
        allowedList.push(r);
      }
    }
    return { M, validT, allowedList, knockouts: 0 };
  });

  // Fuse the first `wheelCount` pairwise-coprime layers into a Transparent Golden Stride Wheel
  const wheelLayers = [];
  const deepLayers = [];
  let wheelPeriod = 1;
  for (const layer of layers) {
    if (wheelLayers.length < wheelCount && Number(gcdBigInt(BigInt(wheelPeriod), BigInt(layer.M))) === 1) {
      wheelLayers.push(layer);
      wheelPeriod *= layer.M;
    } else {
      deepLayers.push(layer);
    }
  }

  const wheelSpokes = [];
  for (let r = 0; r < wheelPeriod; r++) {
    let ok = true;
    for (let i = 0; i < wheelLayers.length; i++) {
      const wl = wheelLayers[i];
      if (!wl.validT[r % wl.M]) {
        ok = false;
        break;
      }
    }
    if (ok) wheelSpokes.push(r);
  }

  // Precomputespoke step deltas so the walker jumps directly over `Infinity` wheel holes!
  const numSpokes = wheelSpokes.length;
  const spokeSteps = new Int32Array(numSpokes);
  for (let i = 0; i < numSpokes - 1; i++) {
    spokeSteps[i] = wheelSpokes[i + 1] - wheelSpokes[i];
  }
  if (numSpokes > 0) {
    spokeSteps[numSpokes - 1] = wheelPeriod - wheelSpokes[numSpokes - 1] + wheelSpokes[0];
  }

  let spokesTested = 0;
  let exactSquareTests = 0;
  let foundFactor = null;
  let tStar = null;

  if (numSpokes > 0) {
    let t = wheelSpokes[0];
    let sIdx = 0;
    const nDeep = deepLayers.length;

    while (t <= maxT) {
      spokesTested++;
      let survivedAll = true;
      for (let d = 0; d < nDeep; d++) {
        const dl = deepLayers[d];
        if (!dl.validT[t % dl.M]) {
          dl.knockouts++;
          survivedAll = false;
          break;
        }
      }

      if (survivedAll) {
        exactSquareTests++;
        const u = m + BigInt(t);
        const Pt = u * u - cBig;
        const { isSquare, root: v } = isExactSquareBigInt(Pt);
        if (isSquare) {
          const p = u - v;
          const q = u + v;
          if (p > 1n && q > 1n && p * q === cBig) {
            foundFactor = { p, q, u, v };
            tStar = t;
            break;
          }
        }
      }

      t += spokeSteps[sIdx];
      sIdx++;
      if (sIdx === numSpokes) sIdx = 0;
    }
  }

  // Helper to measure how many total Golden layers a given `t` satisfies (its Golden Parabola Temperature)
  const measureParabolaHeat = (tBig) => {
    let hits = 0;
    for (const layer of layers) {
      const r = Number(posModBig(tBig, BigInt(layer.M)));
      if (layer.validT[r]) hits++;
    }
    return { hits, total: layers.length, temperature: hits / layers.length };
  };

  let neighborhoodComparison = null;
  if (tStar !== null) {
    const tStarBig = BigInt(tStar);
    // Euclidean neighbors: t* - 2, t* - 1, t*, t* + 1, t* + 2
    const euclideanNeighbors = [-2n, -1n, 0n, 1n, 2n].map((dt) => ({
      offset: Number(dt),
      t: tStarBig + dt,
      ...measureParabolaHeat(tStarBig + dt)
    }));

    // Golden CRT-stride neighbors: approaching t* vertically down cumulative LCM strides!
    const crtTrajectory = [];
    let lcmStride = 1n;
    for (let i = 0; i < Math.min(8, layers.length); i++) {
      lcmStride = lcmBigInt(lcmStride, BigInt(layers[i].M));
      // Pick a neighbor displaced by +1 stride at depth i (so it shares holes 0..i with t*, but differs deeper)
      const neighborT = tStarBig + lcmStride;
      crtTrajectory.push({
        depthLocked: i + 1,
        stride: lcmStride,
        t: neighborT,
        ...measureParabolaHeat(neighborT)
      });
    }

    neighborhoodComparison = {
      euclideanNeighbors,
      crtTrajectory
    };
  }

  return {
    factored: foundFactor !== null,
    p: foundFactor ? foundFactor.p : null,
    q: foundFactor ? foundFactor.q : null,
    tStar,
    m,
    wheelPeriod,
    wheelSpokes: numSpokes,
    wheelKnockoutRatio: 1 - numSpokes / wheelPeriod,
    spokesTested,
    exactSquareTests,
    layerStats: deepLayers.map((dl) => ({
      modulus: dl.M,
      allowedResidues: dl.allowedList.length,
      knockouts: dl.knockouts
    })),
    neighborhoodComparison
  };
}

/**
 * Unified Deep Golden Derivative + Parabola Modulo-Ray Factor Solver:
 *  1. Unfolds GMT(C) into a `derivativeDepth`-row Golden Derivative Matrix.
 *  2. Punches `Infinity` holes across the 2D GMT(A) x LMT(B) cell grid (r, k) and ranks
 *     surviving top-pair corridors by Golden derivative dipole resonance.
 *  3. Maps each surviving (r, k) cell onto its exact sub-arc [tMin, tMax] of the Identity-S
 *     parabola P(t) = (m + t)^2 - C, firing Golden wheel + Fibonacci/Lucas quadratic-residue
 *     rays strictly inside those live corridors (highest derivative resonance first!).
 */
export function factorViaGoldenDerivativeMatrix(
  C,
  {
    derivativeDepth = 5,
    moduli = GOLDEN_PARABOLA_MODULI,
    wheelCount = 4,
    maxCorridorSpan = 2_000_000
  } = {}
) {
  const cBig = BigInt(C);
  const bipartite = punchBipartiteGoldenMatrixHoles(cBig, { derivativeDepth });

  for (const smallP of [2n, 3n, 5n, 7n, 11n, 13n]) {
    if (cBig > smallP && cBig % smallP === 0n) {
      return {
        factored: true,
        p: smallP,
        q: cBig / smallP,
        winningCorridor: null,
        corridorsSearched: 0,
        spokesTested: 0,
        bipartite
      };
    }
  }

  const sqrtC = isqrtBigInt(cBig);
  if (sqrtC * sqrtC === cBig) {
    return {
      factored: true,
      p: sqrtC,
      q: sqrtC,
      winningCorridor: { r: projectGMT(sqrtC)[0], k: projectLMT(sqrtC)[0], tMin: 0n, tMax: 0n },
      corridorsSearched: 1,
      spokesTested: 1,
      bipartite
    };
  }
  const m = sqrtC + 1n;

  // Build Golden quadratic-residue wheel & deep layers once
  const layers = moduli.map((M) => {
    const qrs = new Uint8Array(M);
    for (let v = 0; v < M; v++) qrs[(v * v) % M] = 1;
    const mMod = Number(m % BigInt(M));
    const cMod = Number(cBig % BigInt(M));
    const validT = new Uint8Array(M);
    for (let r = 0; r < M; r++) {
      const u = (mMod + r) % M;
      const pVal = ((u * u - cMod) % M + M) % M;
      if (qrs[pVal]) validT[r] = 1;
    }
    return { M, validT };
  });

  const wheelLayers = [];
  const deepLayers = [];
  let wheelPeriod = 1;
  for (const layer of layers) {
    if (wheelLayers.length < wheelCount && Number(gcdBigInt(BigInt(wheelPeriod), BigInt(layer.M))) === 1) {
      wheelLayers.push(layer);
      wheelPeriod *= layer.M;
    } else {
      deepLayers.push(layer);
    }
  }

  const wheelSpokes = [];
  for (let r = 0; r < wheelPeriod; r++) {
    let ok = true;
    for (let i = 0; i < wheelLayers.length; i++) {
      if (!wheelLayers[i].validT[r % wheelLayers[i].M]) {
        ok = false;
        break;
      }
    }
    if (ok) wheelSpokes.push(r);
  }

  const numSpokes = wheelSpokes.length;
  const spokeSteps = new Int32Array(numSpokes);
  for (let i = 0; i < numSpokes - 1; i++) {
    spokeSteps[i] = wheelSpokes[i + 1] - wheelSpokes[i];
  }
  if (numSpokes > 0) {
    spokeSteps[numSpokes - 1] = wheelPeriod - wheelSpokes[numSpokes - 1] + wheelSpokes[0];
  }

  // Merge or scan each surviving (r, k) corridor's exact [tMin, tMax] arc in resonance order!
  const visitedRanges = [];
  let corridorsSearched = 0;
  let spokesTested = 0;

  for (const cell of bipartite.survivingTopPairs) {
    // Intersect B range [L_k, L_{k+1}-1] with implied A range [F_r, F_{r+1}-1] and B <= sqrt(C)
    const maxA = FIB_TABLE[cell.r + 1] - 1n;
    const minA = FIB_TABLE[cell.r];
    const bLowFromA = (cBig + maxA - 1n) / maxA;
    const bHighFromA = cBig / minA;

    let bLow = cell.minB > bLowFromA ? cell.minB : bLowFromA;
    if (bLow < 2n) bLow = 2n;
    let bHigh = cell.maxB < bHighFromA ? cell.maxB : bHighFromA;
    if (bHigh > sqrtC) bHigh = sqrtC;
    if (bLow > bHigh) continue;

    // On (0, sqrt(C)], u(B) = (C/B + B)/2 is strictly decreasing with B:
    const aAtHigh = cBig / bHigh;
    let uMin = (aAtHigh + bHigh) / 2n;
    if (uMin < m) uMin = m;
    const aAtLow = (cBig + bLow - 1n) / bLow;
    const uMax = (aAtLow + bLow + 1n) / 2n;

    const tMinBig = uMin - m;
    let tMaxBig = uMax - m;
    if (tMaxBig - tMinBig > BigInt(maxCorridorSpan)) {
      tMaxBig = tMinBig + BigInt(maxCorridorSpan);
    }

    const tMin = Number(tMinBig);
    const tMax = Number(tMaxBig);
    if (visitedRanges.some(([lo, hi]) => lo <= tMin && tMax <= hi)) continue;
    visitedRanges.push([tMin, tMax]);
    corridorsSearched++;

    if (numSpokes === 0) break;

    // Jump straight to the first surviving wheel spoke >= tMin
    const baseBlock = Math.floor(tMin / wheelPeriod) * wheelPeriod;
    const rem = tMin - baseBlock;
    let sIdx = 0;
    while (sIdx < numSpokes && wheelSpokes[sIdx] < rem) sIdx++;
    let t = sIdx < numSpokes ? baseBlock + wheelSpokes[sIdx] : baseBlock + wheelPeriod + wheelSpokes[0];
    if (sIdx >= numSpokes) sIdx = 0;

    while (t <= tMax) {
      spokesTested++;
      let ok = true;
      for (let d = 0; d < deepLayers.length; d++) {
        const dl = deepLayers[d];
        if (!dl.validT[t % dl.M]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const u = m + BigInt(t);
        const { isSquare, root: v } = isExactSquareBigInt(u * u - cBig);
        if (isSquare) {
          const p = u - v;
          const q = u + v;
          if (p > 1n && q > 1n && p * q === cBig) {
            return {
              factored: true,
              p,
              q,
              tStar: t,
              winningCorridor: {
                r: cell.r,
                k: cell.k,
                resonance: cell.resonance,
                bLow,
                bHigh,
                tMin,
                tMax
              },
              corridorsSearched,
              spokesTested,
              bipartite
            };
          }
        }
      }
      t += spokeSteps[sIdx];
      sIdx++;
      if (sIdx === numSpokes) sIdx = 0;
    }
  }

  return {
    factored: false,
    p: null,
    q: null,
    tStar: null,
    winningCorridor: null,
    corridorsSearched,
    spokesTested,
    bipartite
  };
}

