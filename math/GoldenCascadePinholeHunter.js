/**
 * GoldenCascadePinholeHunter.js
 *
 * 3-Stage Multi-Scale Isolated Branch Pinhole Hunter (CPU + Wide Metal WebGPU):
 *   Stage 1 ("Fire Bigger Holes" — G-Adic Cold-Spot Basin Knockout & Stride Locking):
 *     Fires wide volleys across pairwise-coprime Golden/Fibonacci/Lucas macro-moduli
 *     (and multi-million-thread composite wheels on WebGPU) to blow entire cold congruence
 *     basins out to `Infinity` at once, locking onto hot transparent macro-strides
 *       x(u) = r_hot + u * S_macro.
 *
 *   Stage 2 ("Slim Down to Gloats" — Base-phi Octave & 5/21 Parabolic Corridor Narrowing):
 *     Sweeps along the hot stride index `u` in 32-bit packed Golden Harmonic Gloats
 *     (`encodeGloat` / `decodeGloat` / `fastParabolicGLog`), leaping across wide flat
 *     bit-shifted / quantized terraces (`(poly(x) >> K) == bucket`) where local finite
 *     differences Delta^1 == 0 stall 1-bit Hensel lifting, bracketing the active Golden
 *     sub-octave corridor `[u_lo, u_hi]`.
 *
 *   Stage 3 ("Slim Down Again to Base-H_i" — Harmonic 1/k Convergence in the Least Reaches):
 *     Switches to 32-bit Base-H_i ("Hloats", `encodeBaseHi` / `decodeBaseHi` / `HARMONIC_TABLE`)
 *     using decelerating 1/k discrete Harmonic quantiles + log-secant & local G-adic polish
 *     inside `[u_lo, u_hi]` to pinpoint the exact integer pinhole `(x*, c*)` without overshooting.
 */

import {
  PHI,
  LOG_PHI,
  CONSTANT_C,
  fastParabolicGLog,
  fastParabolicGExp
} from '../codec/GoldenLogBridge.js';

import { gcdBigInt } from './GAdicHenselDixonSolver.js';
import { modInverseBigInt, computeGoldenHoleTemperature } from './GoldenDerivativeHoleSieve.js';
import { GLOAT_DEFAULT_RUNGS, encodeGloat, decodeGloat } from './GoldenGloatHoleSieve.js';
import {
  HARMONIC_TABLE,
  harmonicNumber,
  bigIntNatLog,
  baseHiLog,
  baseHiExp,
  encodeBaseHi,
  decodeBaseHi
} from './GoldenHarmonicLogSieve.js';

/**
 * Pairwise-coprime Golden (Fibonacci / Lucas / prime-power) Cold-Spot Knockout Bank:
 *   8 (F_6 = 2^3), 9 (F_4^2 = 3^2), 5 (F_5), 7 (L_4), 11 (L_5), 13 (F_7),
 *   17 (F_9 / 2), 29 (L_7), 47 (L_8), 89 (F_11), 199 (L_11), 233 (F_13),
 *   521 (L_13), 1597 (F_17).
 */
export const GOLDEN_COLD_SPOT_MODULI = Object.freeze([
  8, 9, 5, 7, 11, 13, 17, 29, 47, 89, 199, 233, 521, 1597
]);

function absBig(n) {
  return n < 0n ? -n : n;
}

function posModBig(a, m) {
  const r = a % m;
  return r < 0n ? r + m : r;
}

function bigIntToApproxFloat(n) {
  if (n === 0n) return 0.0;
  const sign = n < 0n ? -1.0 : 1.0;
  const mag = n < 0n ? -n : n;
  const bits = mag.toString(2).length;
  if (bits <= 53) return sign * Number(mag);
  const shift = bits - 53;
  return sign * Number(mag >> BigInt(shift)) * Math.pow(2, shift);
}

function floatToClampedBigInt(val, loBig, hiBig) {
  if (!Number.isFinite(val) || val <= 0) return loBig;
  if (val < 9007199254740991) {
    const b = BigInt(Math.round(val));
    return b < loBig ? loBig : b > hiBig ? hiBig : b;
  }
  const exp2 = Math.floor(Math.log2(val));
  const shift = Math.max(0, exp2 - 50);
  const mant = BigInt(Math.round(val / Math.pow(2, shift)));
  const b = mant << BigInt(shift);
  return b < loBig ? loBig : b > hiBig ? hiBig : b;
}

/**
 * Encodes an arbitrary BigInt residual magnitude `|r|` into a 32-bit Gloat descriptor
 * (extending `encodeGloat` smoothly past IEEE-754 `1e308` via `bigIntNatLog`).
 */
export function encodeBigIntResidualGloat(rBig, rungs = GLOAT_DEFAULT_RUNGS) {
  if (rBig === 0n) {
    return encodeGloat(0, rungs);
  }
  const mag = absBig(rBig);
  const bits = mag.toString(2).length;
  if (bits <= 500) {
    return encodeGloat(bigIntToApproxFloat(rBig), rungs);
  }
  const sign = rBig < 0n ? -1 : 1;
  const t = bigIntNatLog(mag) / LOG_PHI;
  const octave = Math.floor(t);
  const frac = Math.max(0, Math.min(1 - 1e-12, t - octave));
  const sub = encodeGloat(sign * Math.pow(PHI, frac), rungs);
  return {
    sign,
    octave,
    rung: sub.rung,
    rungs,
    gLog: t - CONSTANT_C,
    packedU32: sub.packedU32
  };
}

/**
 * Encodes an arbitrary BigInt residual magnitude `|r|` into a 32-bit Base-H_i ("Hloat") descriptor.
 */
export function encodeBigIntResidualBaseHi(rBig) {
  if (rBig === 0n) {
    return encodeBaseHi(0);
  }
  const mag = absBig(rBig);
  const bits = mag.toString(2).length;
  if (bits <= 500) {
    return encodeBaseHi(bigIntToApproxFloat(rBig));
  }
  const sign = rBig < 0n ? -1 : 1;
  const hLog = bigIntNatLog(mag);
  const tier = Math.floor(hLog);
  const mantissa16 = Math.min(65535, Math.round((hLog - tier) * 65536));
  const signBit = sign < 0 ? 1 : 0;
  const biased = Math.max(1, Math.min(0x7fff, tier + 16384));
  return {
    sign,
    tier,
    mantissa16,
    hLog,
    gLog: hLog / LOG_PHI - CONSTANT_C,
    packedU32: (((signBit << 31) | ((biased & 0x7fff) << 16) | (mantissa16 & 0xffff)) >>> 0)
  };
}

/**
 * Normalizes flexible user `traceFn(x[, c])` return shapes into a canonical short-circuit observation:
 *   `{ hit: boolean, clause: number, residual: bigint }`
 *
 * Supported return shapes from `traceFn`:
 *  1. Short-circuit object `{ hit?, clause, residual }` (clause 0 = outer cold-spot gate,
 *     clause 1 = Archimedean/quantized terrace, clause 2 = inner fine pinhole, clause 3 = HIT).
 *  2. Multi-channel object `{ gate, terrace, fine }` (short-circuits automatically across 0 -> 1 -> 2 -> 3).
 *  3. Plain `BigInt` or `number` scalar `val` (compared against `targetAcc`).
 */
export function normalizePinholeObservation(raw, targetAcc = 0n) {
  if (raw !== null && typeof raw === 'object') {
    if ('gate' in raw || 'terrace' in raw || 'fine' in raw) {
      const g = BigInt(raw.gate ?? 0n);
      if (g !== 0n) return { hit: false, clause: 0, residual: g };
      const t = BigInt(raw.terrace ?? 0n);
      if (t !== 0n) return { hit: false, clause: 1, residual: t };
      const f = BigInt(raw.fine ?? 0n);
      if (f !== 0n) return { hit: false, clause: 2, residual: f };
      return { hit: true, clause: 3, residual: 0n };
    }
    if ('clause' in raw && 'residual' in raw) {
      const res = BigInt(raw.residual);
      const hit = raw.hit === true || (raw.clause >= 2 && res === 0n) || raw.clause >= 3;
      return { hit, clause: hit ? 3 : Number(raw.clause), residual: hit ? 0n : res };
    }
  }
  const delta = BigInt(raw) - BigInt(targetAcc);
  return {
    hit: delta === 0n,
    clause: delta === 0n ? 3 : 0,
    residual: delta
  };
}

// ============================================================================
// STAGE 1: "FIRE A BIGGER HOLE" — G-ADIC COLD-SPOT BASIN KNOCKOUT
// ============================================================================

function divisorsDescending(m) {
  const num = Number(m);
  if (num === 8) return [8n, 4n, 2n];
  if (num === 9) return [9n, 3n];
  return [BigInt(num)];
}

/**
 * Stage 1: Fires wide macro-modulus volleys across `moduli` (`[8, 9, 5, 7, 11, 13, 17, 29, ...]`),
 * knocking out entire cold congruence basins `{ base + (a + k*m)*stride }` to `Infinity` whenever
 * witness-verified periodic modular structure (including across a macro-jump `F_41 = 165580141`
 * to prevent quantized bit-shift terraces `>> K` from faking constancy!) proves `residual !== 0 (mod d)`.
 */
export function fireMacroColdSpotHoles({
  evalObs,
  maxSearchBound = 1n << 80n,
  moduli = GOLDEN_COLD_SPOT_MODULI,
  initialCandidates = [0n],
  maxBeamWidth = 32
}) {
  const maxX = BigInt(maxSearchBound);
  let beam = initialCandidates.map((x0) => ({
    base: BigInt(x0),
    stride: 1n
  }));

  let totalBasinsTested = 0;
  let totalColdBasinsKnockedOut = 0;
  const lockedModuli = [];
  const layerTelemetry = [];

  for (const mRaw of moduli) {
    const m = BigInt(mRaw);
    if (beam.length === 0) break;
    if (beam[0].stride * m > maxX) break;

    const nextBeam = [];
    let layerTested = 0;
    let layerKnockedOut = 0;
    let layerLockedFactor = 1n;

    for (const cand of beam) {
      const { base, stride } = cand;
      // Once a branch has already broken past Clause 0 (outer cold-spot gate) into Clause >= 1,
      // cold-spot knockout is complete for this branch — hand straight to Stage 2 Gloats!
      const obBase = evalObs(base);
      if (obBase.hit) {
        return {
          directHit: base,
          unreachable: false,
          beam: [{ base, stride }],
          lockedBase: base,
          lockedStride: stride,
          lockedModuli,
          basinsTested: totalBasinsTested + layerTested,
          coldBasinsKnockedOut: totalColdBasinsKnockedOut + layerKnockedOut,
          eliminatedSpaceFraction: 1.0 - 1.0 / bigIntToApproxFloat(stride),
          layerTelemetry
        };
      }
      if (obBase.clause >= 1) {
        nextBeam.push(cand);
        continue;
      }

      const obs0 = new Array(Number(m));
      let maxClauseSeen = -1;
      let minClauseSeen = 99;

      for (let a = 0; a < Number(m); a++) {
        const x = base + BigInt(a) * stride;
        if (x > maxX) {
          obs0[a] = null;
          continue;
        }
        const ob = evalObs(x);
        obs0[a] = ob;
        layerTested++;
        if (ob.hit) {
          return {
            directHit: x,
            unreachable: false,
            beam: [{ base: x, stride: stride * m }],
            lockedBase: x,
            lockedStride: stride * m,
            lockedModuli: [...lockedModuli, m],
            basinsTested: totalBasinsTested + layerTested,
            coldBasinsKnockedOut: totalColdBasinsKnockedOut + layerKnockedOut,
            eliminatedSpaceFraction: 1.0 - 1.0 / Number(stride * m),
            layerTelemetry
          };
        }
        if (ob.clause > maxClauseSeen) maxClauseSeen = ob.clause;
        if (ob.clause < minClauseSeen) minClauseSeen = ob.clause;
      }

      // Case A: Direct short-circuit clause breakthrough on a strict subset of residues!
      if (maxClauseSeen > minClauseSeen) {
        const hotIndices = [];
        let witnessVerified = true;
        for (let a = 0; a < Number(m); a++) {
          if (obs0[a] && obs0[a].clause === maxClauseSeen) {
            const xWit = base + (BigInt(a) + m) * stride;
            if (xWit <= maxX) {
              const obWit = evalObs(xWit);
              if (obWit.hit) {
                return {
                  directHit: xWit,
                  unreachable: false,
                  beam: [{ base: xWit, stride: stride * m }],
                  lockedBase: xWit,
                  lockedStride: stride * m,
                  lockedModuli: [...lockedModuli, m],
                  basinsTested: totalBasinsTested + layerTested,
                  coldBasinsKnockedOut: totalColdBasinsKnockedOut + (Number(m) - 1),
                  eliminatedSpaceFraction: 1.0 - 1.0 / Number(stride * m),
                  layerTelemetry
                };
              }
              if (obWit.clause < maxClauseSeen) {
                witnessVerified = false;
                break;
              }
            }
            hotIndices.push(a);
          }
        }
        if (witnessVerified && hotIndices.length > 0 && hotIndices.length < Number(m)) {
          layerKnockedOut += Number(m) - hotIndices.length;
          layerLockedFactor = m;
          for (const a of hotIndices) {
            nextBeam.push({ base: base + BigInt(a) * stride, stride: stride * m });
          }
          continue;
        }
      }

      // Case B: Witness-verified periodic modular gate OR Gloat Octave Plunge Breakthrough on single-scalar cold barrier!
      if (minClauseSeen === 0 && maxClauseSeen === 0) {
        // Case B1: Gloat Octave Plunge Breakthrough (when the final factor of M_GATE unlocks on a single-scalar
        // tiered penalty like `g !== 0 ? (g << 68n) : innerTerrace(x)`, plunging hot residues by >= 24 Gloat octaves!)
        const octaves0 = [];
        for (let a = 0; a < Number(m); a++) {
          if (obs0[a]) octaves0.push(encodeBigIntResidualGloat(obs0[a].residual).octave);
        }
        if (octaves0.length === Number(m)) {
          const sortedOct = [...octaves0].sort((u, v) => u - v);
          const coldRefOct = sortedOct[Math.floor((sortedOct.length * 3) / 4)];
          const plunged = [];
          for (let a = 0; a < Number(m); a++) {
            if (coldRefOct - octaves0[a] >= 24) {
              plunged.push(a);
            }
          }
          if (plunged.length > 0 && plunged.length < Number(m)) {
            let plungeVerified = true;
            for (const a of plunged) {
              const xWit = base + (BigInt(a) + m) * stride;
              if (xWit <= maxX) {
                const obW = evalObs(xWit);
                if (obW.hit) {
                  return {
                    directHit: xWit,
                    unreachable: false,
                    beam: [{ base: xWit, stride: stride * m }],
                    lockedBase: xWit,
                    lockedStride: stride * m,
                    lockedModuli: [...lockedModuli, m],
                    basinsTested: totalBasinsTested + layerTested,
                    coldBasinsKnockedOut: totalColdBasinsKnockedOut + (Number(m) - plunged.length),
                    eliminatedSpaceFraction: 1.0 - 1.0 / Number(stride * m),
                    layerTelemetry
                  };
                }
                const wOct = encodeBigIntResidualGloat(obW.residual).octave;
                if (coldRefOct - wOct < 16) {
                  plungeVerified = false;
                  break;
                }
              }
            }
            if (plungeVerified) {
              layerKnockedOut += Number(m) - plunged.length;
              layerLockedFactor = m;
              for (const a of plunged) {
                nextBeam.push({ base: base + BigInt(a) * stride, stride: stride * m });
              }
              continue;
            }
          }
        }

        // Case B2: Witness-verified periodic modular congruence across near (+m) and far (+F_41 * m) periods
        let gCommon = 0n;
        let allValid = true;
        for (let a = 0; a < Number(m); a++) {
          if (!obs0[a]) {
            allValid = false;
            break;
          }
          gCommon = gcdBigInt(gCommon, absBig(obs0[a].residual));
        }

        if (allValid && gCommon > 0n) {
          // Verify gCommon also divides shifted witnesses (so dividing by gCommon preserves exact zero set!)
          const maxKAvail = (maxX - base) / (m * stride);
          const kNear = 1n;
          const kFar = maxKAvail >= 165580141n ? 165580141n : maxKAvail >= 28657n ? 28657n : maxKAvail;

          if (kFar >= 2n) {
            const coldFloorOct =
              octaves0.length > 0
                ? [...octaves0].sort((u, v) => u - v)[Math.floor((octaves0.length * 3) / 4)]
                : -999999;
            const obsNear = new Array(Number(m));
            const obsFar = new Array(Number(m));
            const nearPlunged = new Array(Number(m)).fill(false);
            const farPlunged = new Array(Number(m)).fill(false);

            for (let a = 0; a < Number(m); a++) {
              const xN = base + (BigInt(a) + kNear * m) * stride;
              const xF = base + (BigInt(a) + kFar * m) * stride;
              obsNear[a] = evalObs(xN);
              if (obsNear[a].hit) {
                return {
                  directHit: xN,
                  unreachable: false,
                  beam: [{ base: xN, stride: stride * m }],
                  lockedBase: xN,
                  lockedStride: stride * m,
                  lockedModuli: [...lockedModuli, m],
                  basinsTested: totalBasinsTested + layerTested,
                  coldBasinsKnockedOut: totalColdBasinsKnockedOut,
                  eliminatedSpaceFraction: 1.0,
                  layerTelemetry
                };
              }
              obsFar[a] = evalObs(xF);
              if (obsFar[a].hit) {
                return {
                  directHit: xF,
                  unreachable: false,
                  beam: [{ base: xF, stride: stride * m }],
                  lockedBase: xF,
                  lockedStride: stride * m,
                  lockedModuli: [...lockedModuli, m],
                  basinsTested: totalBasinsTested + layerTested,
                  coldBasinsKnockedOut: totalColdBasinsKnockedOut,
                  eliminatedSpaceFraction: 1.0,
                  layerTelemetry
                };
              }
              const octN = encodeBigIntResidualGloat(obsNear[a].residual).octave;
              const octF = encodeBigIntResidualGloat(obsFar[a].residual).octave;
              nearPlunged[a] = coldFloorOct - octN >= 24;
              farPlunged[a] = coldFloorOct - octF >= 24;
              if (!nearPlunged[a]) gCommon = gcdBigInt(gCommon, absBig(obsNear[a].residual));
              if (!farPlunged[a]) gCommon = gcdBigInt(gCommon, absBig(obsFar[a].residual));
            }
            const scaleDiv = gCommon > 1n ? gCommon : 1n;

            let matchedDivisor = null;
            let survivingSubResidues = null;

            for (const d of divisorsDescending(m)) {
              const stepD = Number(d);
              let periodic = true;
              const distinctModValues = new Set();

              for (let a = 0; a < Number(m); a++) {
                const r0 = posModBig(obs0[a].residual / scaleDiv, d);
                const rBaseD = posModBig(obs0[a % stepD].residual / scaleDiv, d);
                const rNear = nearPlunged[a] ? 0n : posModBig(obsNear[a].residual / scaleDiv, d);
                const rFar = farPlunged[a] ? 0n : posModBig(obsFar[a].residual / scaleDiv, d);

                if (r0 !== rBaseD || r0 !== rNear || r0 !== rFar) {
                  periodic = false;
                  break;
                }
                distinctModValues.add(r0);
              }

              if (periodic) {
                const hotD = [];
                for (let a = 0; a < stepD; a++) {
                  if (posModBig(obs0[a].residual / scaleDiv, d) === 0n) {
                    hotD.push(a);
                  }
                }
                if (hotD.length > 0 && hotD.length < stepD) {
                  matchedDivisor = d;
                  survivingSubResidues = hotD;
                  break;
                }
                if (hotD.length === 0 && distinctModValues.size >= 2) {
                  return {
                    directHit: null,
                    unreachable: true,
                    unreachableModulus: d,
                    beam: [],
                    lockedBase: null,
                    lockedStride: stride,
                    lockedModuli,
                    basinsTested: totalBasinsTested + layerTested,
                    coldBasinsKnockedOut: totalColdBasinsKnockedOut + stepD,
                    eliminatedSpaceFraction: 1.0,
                    layerTelemetry
                  };
                }
              }
            }

            if (matchedDivisor !== null) {
              const stepD = Number(matchedDivisor);
              layerKnockedOut += stepD - survivingSubResidues.length;
              layerLockedFactor = matchedDivisor;
              for (const a of survivingSubResidues) {
                nextBeam.push({
                  base: base + BigInt(a) * stride,
                  stride: stride * matchedDivisor
                });
              }
              continue;
            }
          }
        }
      }

      // No periodic knockout on modulus m: keep candidate unchanged so Stage 2 & 3 can attack Archimedean terraces!
      nextBeam.push(cand);
    }

    totalBasinsTested += layerTested;
    totalColdBasinsKnockedOut += layerKnockedOut;

    if (layerLockedFactor > 1n) {
      lockedModuli.push(layerLockedFactor);
      layerTelemetry.push({
        modulus: m,
        lockedFactor: layerLockedFactor,
        knockedOutBasins: layerKnockedOut,
        survivingBranches: nextBeam.length,
        newStride: nextBeam[0]?.stride ?? 1n
      });
    }

    // Cap beam width prioritizing highest short-circuit clause, then smallest residual magnitude
    if (nextBeam.length > maxBeamWidth) {
      const scored = nextBeam.map((c) => ({ c, ob: evalObs(c.base) }));
      scored.sort((u, v) => {
        if (v.ob.clause !== u.ob.clause) return v.ob.clause - u.ob.clause;
        const au = absBig(u.ob.residual);
        const av = absBig(v.ob.residual);
        return au < av ? -1 : au > av ? 1 : 0;
      });
      beam = scored.slice(0, maxBeamWidth).map((s) => s.c);
    } else {
      beam = nextBeam;
    }
  }

  const primary = beam[0] ?? { base: 0n, stride: 1n };
  const strideFloat = bigIntToApproxFloat(primary.stride);
  const eliminatedSpaceFraction = strideFloat > 1 ? 1.0 - 1.0 / strideFloat : 0.0;

  // Measure Euclidean cold-neighbor contrast vs stride-locked hot neighbor!
  const hotProbeObs = evalObs(primary.base);
  const coldNeighborObs = primary.stride > 1n ? evalObs(primary.base + 1n) : hotProbeObs;

  return {
    directHit: hotProbeObs.hit ? primary.base : null,
    unreachable: beam.length === 0,
    beam,
    lockedBase: primary.base,
    lockedStride: primary.stride,
    lockedModuli,
    basinsTested: totalBasinsTested,
    coldBasinsKnockedOut: totalColdBasinsKnockedOut,
    eliminatedSpaceFraction,
    hotColdContrast: {
      hotClause: hotProbeObs.clause,
      hotResidualGloatOctave: encodeBigIntResidualGloat(hotProbeObs.residual).octave,
      euclideanNeighborClause: coldNeighborObs.clause,
      euclideanNeighborGloatOctave: encodeBigIntResidualGloat(coldNeighborObs.residual).octave
    },
    layerTelemetry
  };
}

// ============================================================================
// STAGE 2: "SLIM DOWN TO GLOATS" — BASE-PHI OCTAVE & 5/21 PARABOLIC NARROWING
// ============================================================================

/**
 * Evaluates a candidate stride coordinate `u` along `x(u) = base + u * stride` and projects
 * its clause-1 (terrace / macro) residual into a 32-bit Golden Gloat descriptor.
 */
function probeStrideGloat(evalObs, base, stride, u, cache) {
  const key = u.toString();
  if (cache.has(key)) return cache.get(key);
  const x = base + u * stride;
  const ob = evalObs(x);
  // Once clause >= 2, the terrace / coarse residual itself has collapsed to 0!
  const coarseZero = ob.hit || ob.clause >= 2;
  const coarseResidual = coarseZero ? 0n : ob.residual;
  const gloat = encodeBigIntResidualGloat(coarseResidual);
  const entry = { u, x, ob, coarseZero, coarseResidual, gloat };
  cache.set(key, entry);
  return entry;
}

/**
 * Stage 2: Sweeps along the hot stride lattice `x(u) = lockedBase + u * lockedStride`
 * (`u in [0, maxU]`) using Base-phi Gloat octaves (`u_k = round(decodeGloat(octave k))`)
 * and `quantx` / `5/21` parabolic Gloat sub-octave interpolation.
 *
 * Handles BOTH:
 *  - Signed monotone / curved terrace residuals (sign crossing `< 0` <-> `> 0`), and
 *  - Unsigned V-shaped distance residuals `|terrace(x) - target|` (Golden-section trisection in Gloat `gLog` space!).
 */
export function slimWithGloatOctaves({
  evalObs,
  lockedBase,
  lockedStride,
  maxSearchBound = 1n << 80n,
  rungsPerSubdivision = 8,
  gloatSlimRounds = 6,
  targetCorridorMaxSpan = 1n << 18n
}) {
  const maxX = BigInt(maxSearchBound);
  if (lockedBase > maxX) {
    return { directHit: null, terraceSample: null, uLo: 0n, uHi: 0n, gloatProbesUsed: 0, gloatHistory: [] };
  }
  const maxU = (maxX - lockedBase) / lockedStride;
  const cache = new Map();
  const gloatHistory = [];

  const p0 = probeStrideGloat(evalObs, lockedBase, lockedStride, 0n, cache);
  if (p0.ob.hit) {
    return { directHit: p0.x, terraceSample: p0, uLo: 0n, uHi: 0n, gloatProbesUsed: cache.size, gloatHistory };
  }
  if (maxU === 0n) {
    return {
      directHit: null,
      terraceSample: p0.coarseZero ? p0 : null,
      uLo: 0n,
      uHi: 0n,
      gloatProbesUsed: cache.size,
      gloatHistory
    };
  }

  // 1. Exponential Gloat Octave Sweep: u_k = decodeGloat({ sign: 1, octave: k, rung: 0 }) ~ phi^k
  const octaveSamples = [p0];
  const maxUFloat = bigIntToApproxFloat(maxU);
  const maxOctave = Math.ceil(Math.log(Math.max(2, maxUFloat)) / LOG_PHI) + 1;

  let terraceHitSample = p0.coarseZero ? p0 : null;
  let signCrossIdx = -1;

  for (let oct = 0; oct <= maxOctave; oct++) {
    const gWord = encodeGloat(Math.pow(PHI, oct));
    const decodedU = oct === maxOctave ? maxU : floatToClampedBigInt(decodeGloat(gWord), 1n, maxU);
    const prevU = octaveSamples[octaveSamples.length - 1].u;
    const uProbe = decodedU <= prevU ? (prevU < maxU ? prevU + 1n : maxU) : decodedU;

    const sample = probeStrideGloat(evalObs, lockedBase, lockedStride, uProbe, cache);
    octaveSamples.push(sample);
    gloatHistory.push({
      phase: 'octave_sweep',
      uOctave: oct,
      u: uProbe,
      residualGloatOctave: sample.gloat.octave,
      residualGloatRung: sample.gloat.rung,
      clause: sample.ob.clause
    });

    if (sample.ob.hit) {
      return { directHit: sample.x, terraceSample: sample, uLo: uProbe, uHi: uProbe, gloatProbesUsed: cache.size, gloatHistory };
    }
    if (sample.coarseZero && terraceHitSample === null) {
      terraceHitSample = sample;
      break;
    }

    const prev = octaveSamples[octaveSamples.length - 2];
    if (
      (prev.coarseResidual < 0n && sample.coarseResidual > 0n) ||
      (prev.coarseResidual > 0n && sample.coarseResidual < 0n)
    ) {
      signCrossIdx = octaveSamples.length - 2;
      break;
    }

    if (uProbe >= maxU) break;
  }

  // Determine initial active Gloat octave bracket [uLo, uHi]
  let uLo = 0n;
  let uHi = maxU;

  if (terraceHitSample !== null) {
    const idx = octaveSamples.indexOf(terraceHitSample);
    uLo = idx > 0 ? octaveSamples[idx - 1].u : 0n;
    uHi = idx + 1 < octaveSamples.length ? octaveSamples[idx + 1].u : maxU;
  } else if (signCrossIdx >= 0) {
    uLo = octaveSamples[signCrossIdx].u;
    uHi = octaveSamples[signCrossIdx + 1].u;
  } else {
    // Unsigned V-shaped residual: center around the minimum Gloat-error sample!
    let bestIdx = 0;
    for (let i = 1; i < octaveSamples.length; i++) {
      if (absBig(octaveSamples[i].coarseResidual) < absBig(octaveSamples[bestIdx].coarseResidual)) {
        bestIdx = i;
      }
    }
    uLo = bestIdx > 0 ? octaveSamples[bestIdx - 1].u : 0n;
    uHi = bestIdx + 1 < octaveSamples.length ? octaveSamples[bestIdx + 1].u : maxU;
  }

  // 2. Gloat Harmonic-Rung Subdivision across [uLo, uHi] using Gloat log-interpolation
  for (let round = 0; round < gloatSlimRounds && uHi - uLo > targetCorridorMaxSpan; round++) {
    if (terraceHitSample !== null) break;

    const pLo = probeStrideGloat(evalObs, lockedBase, lockedStride, uLo, cache);
    const pHi = probeStrideGloat(evalObs, lockedBase, lockedStride, uHi, cache);
    const signedBracket =
      (pLo.coarseResidual < 0n && pHi.coarseResidual > 0n) ||
      (pLo.coarseResidual > 0n && pHi.coarseResidual < 0n);

    // Sample `rungsPerSubdivision` Gloat-spaced rungs across [uLo, uHi] in log_phi space
    const span = uHi - uLo;
    const gSpan = encodeBigIntResidualGloat(span);
    const rungGrid = [pLo];

    // Also include 5/21 Gloat parabolic log-secant estimate if signed!
    if (signedBracket) {
      const wLo = bigIntToApproxFloat(absBig(pLo.coarseResidual));
      const wHi = bigIntToApproxFloat(absBig(pHi.coarseResidual));
      const fracSecant = Math.max(0.05, Math.min(0.95, wLo / Math.max(1e-30, wLo + wHi)));
      const uSec = uLo + floatToClampedBigInt(bigIntToApproxFloat(span) * fracSecant, 1n, span - 1n);
      const sSec = probeStrideGloat(evalObs, lockedBase, lockedStride, uSec, cache);
      if (sSec.ob.hit) {
        return { directHit: sSec.x, terraceSample: sSec, uLo: uSec, uHi: uSec, gloatProbesUsed: cache.size, gloatHistory };
      }
      if (sSec.coarseZero) {
        terraceHitSample = sSec;
      }
      rungGrid.push(sSec);
    }

    for (let r = 1; r < rungsPerSubdivision; r++) {
      // Uniform steps in Gloat log-space across the octave span, + linear blend so large uLo doesn't bunch
      const alpha = r / rungsPerSubdivision;
      const gFrac = (Math.pow(PHI, alpha) - 1.0) / (PHI - 1.0); // Golden harmonic curve in [0, 1]
      const offset = floatToClampedBigInt(bigIntToApproxFloat(span) * gFrac, 1n, span - 1n);
      const uCand = uLo + offset;
      const s = probeStrideGloat(evalObs, lockedBase, lockedStride, uCand, cache);
      if (s.ob.hit) {
        return { directHit: s.x, terraceSample: s, uLo: uCand, uHi: uCand, gloatProbesUsed: cache.size, gloatHistory };
      }
      if (s.coarseZero && terraceHitSample === null) {
        terraceHitSample = s;
      }
      rungGrid.push(s);
    }
    rungGrid.push(pHi);
    rungGrid.sort((a, b) => (a.u < b.u ? -1 : a.u > b.u ? 1 : 0));

    if (terraceHitSample !== null) {
      // Bracket tightly around the discovered terrace point
      let loBound = uLo;
      let hiBound = uHi;
      for (const s of rungGrid) {
        if (!s.coarseZero && s.u < terraceHitSample.u && s.u > loBound) loBound = s.u;
        if (!s.coarseZero && s.u > terraceHitSample.u && s.u < hiBound) hiBound = s.u;
      }
      uLo = loBound;
      uHi = hiBound;
      break;
    }

    let narrowed = false;
    if (signedBracket) {
      for (let i = 0; i + 1 < rungGrid.length; i++) {
        const a = rungGrid[i];
        const b = rungGrid[i + 1];
        if (
          (a.coarseResidual < 0n && b.coarseResidual > 0n) ||
          (a.coarseResidual > 0n && b.coarseResidual < 0n)
        ) {
          uLo = a.u;
          uHi = b.u;
          narrowed = true;
          break;
        }
      }
    }

    if (!narrowed) {
      let bestI = 0;
      for (let i = 1; i < rungGrid.length; i++) {
        if (absBig(rungGrid[i].coarseResidual) < absBig(rungGrid[bestI].coarseResidual)) {
          bestI = i;
        }
      }
      uLo = bestI > 0 ? rungGrid[bestI - 1].u : rungGrid[0].u;
      uHi = bestI + 1 < rungGrid.length ? rungGrid[bestI + 1].u : rungGrid[rungGrid.length - 1].u;
    }

    gloatHistory.push({
      phase: 'gloat_rung_slim',
      round,
      spanGloatOctave: gSpan.octave,
      uLo,
      uHi
    });
  }

  return {
    directHit: null,
    terraceSample: terraceHitSample,
    uLo,
    uHi,
    gloatProbesUsed: cache.size,
    gloatHistory
  };
}

// ============================================================================
// STAGE 3: "SLIM DOWN TO BASE-H_i" — HARMONIC 1/k LEAST-REACHES CONVERGENCE
// ============================================================================

/**
 * Generates decelerating discrete Base-H_i ("Hloat") Harmonic offsets inside `[uLo, uHi]`
 * centered around `uPivot` using `HARMONIC_TABLE[k] = sum_{j=1}^k 1/j` & `baseHiExp`!
 */
function generateBaseHiHarmonicProbes(uLo, uHi, uPivot, numSpokes = 8) {
  const mid = (uLo + uHi) >> 1n;
  const probes = new Set([uLo, uHi, mid, uPivot]);
  if (uPivot > uLo) probes.add(uPivot - 1n);
  if (uPivot < uHi) probes.add(uPivot + 1n);

  const leftSpan = uPivot - uLo;
  const rightSpan = uHi - uPivot;

  const hMax = HARMONIC_TABLE[numSpokes];
  for (let k = 1; k <= numSpokes; k++) {
    // Exponentially/harmonically graded spokes from tiny least-reaches steps up to full span
    const hRatio = HARMONIC_TABLE[k] / hMax;
    const fineFrac = Math.pow(hRatio, 3.0);
    if (leftSpan > 0n) {
      const dL = floatToClampedBigInt(bigIntToApproxFloat(leftSpan) * fineFrac, 1n, leftSpan);
      probes.add(uPivot - dL);
    }
    if (rightSpan > 0n) {
      const dR = floatToClampedBigInt(bigIntToApproxFloat(rightSpan) * fineFrac, 1n, rightSpan);
      probes.add(uPivot + dR);
    }
  }
  return Array.from(probes).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Stage 3: Takes the Gloat-slimmed corridor `[uLo, uHi]` along `x(u) = lockedBase + u * lockedStride`
 * and converges in **Base-H_i ("Hloats")** to:
 *   1. Collapse `[uLo, uHi]` onto the exact quantized terrace `[tLo, tHi]` where `clause >= 2`
 *      (or `residual === 0` if there is no separate inner pinhole).
 *   2. Pinpoint the exact integer `u*` inside `[tLo, tHi]` where the fine inner pinhole hits `0`
 *      using Base-H_i harmonic secant/bisection + local G-adic sub-stride locking!
 */
export function convergeWithBaseHi({
  evalObs,
  lockedBase,
  lockedStride,
  uLo: initLo,
  uHi: initHi,
  initialTerraceSample = null,
  maxHarmonicRounds = 64,
  microScanLimit = 2048
}) {
  const cache = new Map();
  const evalU = (u) => {
    const k = u.toString();
    if (cache.has(k)) return cache.get(k);
    const x = lockedBase + u * lockedStride;
    const ob = evalObs(x);
    const coarseZero = ob.hit || ob.clause >= 2;
    const coarseRes = coarseZero ? 0n : ob.residual;
    const hloat = encodeBigIntResidualBaseHi(ob.residual);
    const item = { u, x, ob, coarseZero, coarseRes, hloat };
    cache.set(k, item);
    return item;
  };

  let lo = initLo;
  let hi = initHi;
  const baseHiHistory = [];

  let terraceSeed = initialTerraceSample ? evalU(initialTerraceSample.u) : null;
  if (terraceSeed && terraceSeed.ob.hit) {
    return { solved: true, solutionX: terraceSeed.x, solutionU: terraceSeed.u, baseHiProbes: cache.size, baseHiHistory };
  }

  // Phase 3A: Base-H_i Harmonic Convergence onto the active terrace (coarseZero === true)
  for (let round = 0; round < maxHarmonicRounds && terraceSeed === null && hi - lo > BigInt(microScanLimit); round++) {
    const sLo = evalU(lo);
    const sHi = evalU(hi);
    if (sLo.ob.hit) return { solved: true, solutionX: sLo.x, solutionU: lo, baseHiProbes: cache.size, baseHiHistory };
    if (sHi.ob.hit) return { solved: true, solutionX: sHi.x, solutionU: hi, baseHiProbes: cache.size, baseHiHistory };
    if (sLo.coarseZero) {
      terraceSeed = sLo;
      break;
    }
    if (sHi.coarseZero) {
      terraceSeed = sHi;
      break;
    }

    const span = hi - lo;
    const signed =
      (sLo.coarseRes < 0n && sHi.coarseRes > 0n) || (sLo.coarseRes > 0n && sHi.coarseRes < 0n);

    // Exact unclamped secant pivot (with midpoint automatically included in generateBaseHiHarmonicProbes!)
    let uPivot = lo + (span >> 1n);
    if (signed) {
      const fLo = bigIntToApproxFloat(absBig(sLo.coarseRes));
      const fHi = bigIntToApproxFloat(absBig(sHi.coarseRes));
      const linearWeight = fLo / Math.max(1e-30, fLo + fHi);
      uPivot = lo + floatToClampedBigInt(bigIntToApproxFloat(span) * linearWeight, 1n, span - 1n);
    }

    const uCandidates = generateBaseHiHarmonicProbes(lo, hi, uPivot, 6);
    const samples = uCandidates.map(evalU);

    for (const s of samples) {
      if (s.ob.hit) {
        return { solved: true, solutionX: s.x, solutionU: s.u, baseHiProbes: cache.size, baseHiHistory };
      }
      if (s.coarseZero) {
        terraceSeed = s;
        break;
      }
    }
    if (terraceSeed !== null) {
      for (const s of samples) {
        if (!s.coarseZero && s.u < terraceSeed.u && s.u > lo) lo = s.u;
        if (!s.coarseZero && s.u > terraceSeed.u && s.u < hi) hi = s.u;
      }
      break;
    }

    let updated = false;
    if (signed) {
      for (let i = 0; i + 1 < samples.length; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        if ((a.coarseRes < 0n && b.coarseRes > 0n) || (a.coarseRes > 0n && b.coarseRes < 0n)) {
          lo = a.u;
          hi = b.u;
          updated = true;
          break;
        }
      }
    }
    if (!updated) {
      let best = 0;
      for (let i = 1; i < samples.length; i++) {
        if (absBig(samples[i].coarseRes) < absBig(samples[best].coarseRes)) best = i;
      }
      lo = best > 0 ? samples[best - 1].u : samples[0].u;
      hi = best + 1 < samples.length ? samples[best + 1].u : samples[samples.length - 1].u;
    }

    baseHiHistory.push({
      phase: 'base_hi_terrace_collapse',
      round,
      spanHloatTier: encodeBigIntResidualBaseHi(hi - lo).tier,
      lo,
      hi
    });
  }

  // Direct micro-window scan once hi - lo <= microScanLimit
  if (terraceSeed === null && hi - lo <= BigInt(microScanLimit)) {
    for (let u = lo; u <= hi; u++) {
      const s = evalU(u);
      if (s.ob.hit) {
        return { solved: true, solutionX: s.x, solutionU: u, baseHiProbes: cache.size, baseHiHistory };
      }
      if (s.coarseZero && terraceSeed === null) {
        terraceSeed = s;
      }
    }
  }

  if (terraceSeed === null) {
    return { solved: false, solutionX: null, solutionU: null, baseHiProbes: cache.size, baseHiHistory };
  }

  // Phase 3B: Exact Terrace Boundary Lock `[tLo, tHi]` via Base-H_i binary/harmonic edge pinch
  let leftOut = lo;
  let leftIn = terraceSeed.u;
  if (evalU(leftOut).coarseZero) {
    tLoExpand: {
      let step = 1n;
      while (leftOut > 0n) {
        const cand = leftOut > step ? leftOut - step : 0n;
        const sc = evalU(cand);
        if (sc.ob.hit) return { solved: true, solutionX: sc.x, solutionU: cand, baseHiProbes: cache.size, baseHiHistory };
        if (!sc.coarseZero) {
          leftOut = cand;
          break tLoExpand;
        }
        leftIn = cand;
        if (cand === 0n) break;
        step <<= 1n;
      }
    }
  }
  while (leftIn - leftOut > 1n && !evalU(leftOut).coarseZero) {
    const mid = (leftOut + leftIn) >> 1n;
    const sm = evalU(mid);
    if (sm.ob.hit) return { solved: true, solutionX: sm.x, solutionU: mid, baseHiProbes: cache.size, baseHiHistory };
    if (sm.coarseZero) leftIn = mid;
    else leftOut = mid;
  }
  const tLo = evalU(leftOut).coarseZero ? leftOut : leftIn;

  let rightIn = terraceSeed.u;
  let rightOut = hi;
  if (evalU(rightOut).coarseZero) {
    let step = 1n;
    while (true) {
      const cand = rightOut + step;
      const sc = evalU(cand);
      if (sc.ob.hit) return { solved: true, solutionX: sc.x, solutionU: cand, baseHiProbes: cache.size, baseHiHistory };
      if (!sc.coarseZero) {
        rightOut = cand;
        break;
      }
      rightIn = cand;
      step <<= 1n;
    }
  }
  while (rightOut - rightIn > 1n && !evalU(rightOut).coarseZero) {
    const mid = (rightIn + rightOut) >> 1n;
    const sm = evalU(mid);
    if (sm.ob.hit) return { solved: true, solutionX: sm.x, solutionU: mid, baseHiProbes: cache.size, baseHiHistory };
    if (sm.coarseZero) rightIn = mid;
    else rightOut = mid;
  }
  const tHi = evalU(rightOut).coarseZero ? rightOut : rightIn;

  baseHiHistory.push({
    phase: 'terrace_locked',
    tLo,
    tHi,
    terraceWidthStrides: tHi - tLo + 1n
  });

  // Phase 3C: Pinpoint exact inner pinhole inside `[tLo, tHi]`!
  // 1) Fast 2-probe monotone Base-H_i secant + bisection check FIRST (solves curved/monotone inner pinholes in ~10 probes!)
  const sTLo = evalU(tLo);
  if (sTLo.ob.hit) return { solved: true, solutionX: sTLo.x, solutionU: tLo, baseHiProbes: cache.size, baseHiHistory };
  const sTHi = evalU(tHi);
  if (sTHi.ob.hit) return { solved: true, solutionX: sTHi.x, solutionU: tHi, baseHiProbes: cache.size, baseHiHistory };

  if ((sTLo.ob.residual < 0n && sTHi.ob.residual > 0n) || (sTLo.ob.residual > 0n && sTHi.ob.residual < 0n)) {
    let vLo = tLo;
    let vHi = tHi;
    let rLo = sTLo.ob.residual;
    let rHi = sTHi.ob.residual;

    while (vHi - vLo > 1n) {
      const vSpan = vHi - vLo;
      const w = bigIntToApproxFloat(absBig(rLo)) / Math.max(1e-30, bigIntToApproxFloat(absBig(rLo) + absBig(rHi)));
      const vSec = vLo + floatToClampedBigInt(bigIntToApproxFloat(vSpan) * w, 1n, vSpan - 1n);
      const sSec = evalU(vSec);
      if (sSec.ob.hit) {
        return { solved: true, solutionX: sSec.x, solutionU: sSec.u, baseHiProbes: cache.size, baseHiHistory };
      }
      if ((rLo < 0n && sSec.ob.residual > 0n) || (rLo > 0n && sSec.ob.residual < 0n)) {
        vHi = vSec;
        rHi = sSec.ob.residual;
      } else {
        vLo = vSec;
        rLo = sSec.ob.residual;
      }
      if (vHi - vLo > 1n) {
        const vMid = (vLo + vHi) >> 1n;
        const sMid = evalU(vMid);
        if (sMid.ob.hit) {
          return { solved: true, solutionX: sMid.x, solutionU: sMid.u, baseHiProbes: cache.size, baseHiHistory };
        }
        if ((rLo < 0n && sMid.ob.residual > 0n) || (rLo > 0n && sMid.ob.residual < 0n)) {
          vHi = vMid;
          rHi = sMid.ob.residual;
        } else {
          vLo = vMid;
          rLo = sMid.ob.residual;
        }
      }
    }
  }

  // 2) Fallback for non-monotone / modular inner pinholes: local G-adic sub-stride locking + micro-volley!
  let subOffset = 0n;
  let subStride = 1n;
  const terraceLen = tHi - tLo + 1n;

  if (terraceLen > BigInt(microScanLimit)) {
    for (const pm of GOLDEN_COLD_SPOT_MODULI) {
      const m = BigInt(pm);
      if (subStride * m > terraceLen) break;
      if (subOffset + 2n * m * subStride >= terraceLen) break;

      const r0 = new Array(pm);
      let periodic = true;
      for (let a = 0; a < pm; a++) {
        const u0 = tLo + subOffset + BigInt(a) * subStride;
        const u1 = u0 + m * subStride;
        const s0 = evalU(u0);
        if (s0.ob.hit) return { solved: true, solutionX: s0.x, solutionU: u0, baseHiProbes: cache.size, baseHiHistory };
        const s1 = evalU(u1);
        if (s1.ob.hit) return { solved: true, solutionX: s1.x, solutionU: u1, baseHiProbes: cache.size, baseHiHistory };

        if (!s0.coarseZero || !s1.coarseZero) {
          periodic = false;
          break;
        }
        const m0 = posModBig(s0.ob.residual, m);
        const m1 = posModBig(s1.ob.residual, m);
        if (m0 !== m1) {
          periodic = false;
          break;
        }
        r0[a] = m0;
      }

      if (periodic) {
        const hotA = [];
        for (let a = 0; a < pm; a++) {
          if (r0[a] === 0n) hotA.push(a);
        }
        if (hotA.length === 1) {
          subOffset = subOffset + BigInt(hotA[0]) * subStride;
          subStride = subStride * m;
        }
      }
    }
  }

  const maxV = (tHi - (tLo + subOffset)) / subStride;
  const scanCap = maxV < BigInt(microScanLimit * 8) ? maxV : BigInt(microScanLimit * 8);
  for (let v = 0n; v <= scanCap; v++) {
    const s = evalU(tLo + subOffset + v * subStride);
    if (s.ob.hit) {
      return { solved: true, solutionX: s.x, solutionU: s.u, baseHiProbes: cache.size, baseHiHistory };
    }
  }

  return { solved: false, solutionX: null, solutionU: null, baseHiProbes: cache.size, baseHiHistory };
}

/**
 * Full 3-Stage Multi-Scale Isolated Branch Pinhole Cascade (CPU):
 *   Stage 1: Macro G-Adic Cold-Spot Basin Knockout ("Fire a Bigger Hole")
 *   Stage 2: Meso Gloat Base-phi Octave & Rung Slimming ("Slim Down to Gloats")
 *   Stage 3: Micro Base-H_i Harmonic Convergence ("Slim Down to Base-H_i")
 */
export function solveCascadeBranchPinhole({
  traceFn,
  targetAcc = 0n,
  maxSearchBound = 1n << 80n,
  moduli = GOLDEN_COLD_SPOT_MODULI,
  initialCandidates = [0n],
  stepPinhole = null,
  maxBeamWidth = 16
}) {
  if (typeof traceFn !== 'function') {
    throw new TypeError('solveCascadeBranchPinhole requires a traceFn(x[, c]) function');
  }
  const t0 = performance.now();
  let evaluations = 0;

  // Optional step/counter pinhole (e.g., `&& c == 19`)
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
        solution: null,
        lockedStep: null,
        evaluations,
        elapsedMs: performance.now() - t0
      };
    }
  }

  const evalObs = (x) => {
    evaluations++;
    const raw = lockedStep !== undefined ? traceFn(x, lockedStep) : traceFn(x);
    return normalizePinholeObservation(raw, targetAcc);
  };

  // STAGE 1: Fire Bigger Holes (G-Adic Cold-Spot Basin Knockout)
  const stage1 = fireMacroColdSpotHoles({
    evalObs,
    maxSearchBound,
    moduli,
    initialCandidates,
    maxBeamWidth
  });

  if (stage1.directHit !== null) {
    return {
      solved: true,
      solvedAtStage: 1,
      solution: stage1.directHit,
      lockedStep: lockedStep ?? null,
      evaluations,
      elapsedMs: performance.now() - t0,
      stage1,
      stage2: null,
      stage3: null
    };
  }

  if (stage1.unreachable) {
    return {
      solved: false,
      reason: 'cold_spot_knockout_proved_unreachable',
      solution: null,
      lockedStep: lockedStep ?? null,
      evaluations,
      elapsedMs: performance.now() - t0,
      stage1,
      stage2: null,
      stage3: null
    };
  }

  // Run Stages 2 & 3 across surviving macro-stride branches (typically 1 unique CRT branch!)
  for (const branch of stage1.beam) {
    // STAGE 2: Slim Down to Gloats
    const stage2 = slimWithGloatOctaves({
      evalObs,
      lockedBase: branch.base,
      lockedStride: branch.stride,
      maxSearchBound
    });

    if (stage2.directHit !== null) {
      return {
        solved: true,
        solvedAtStage: 2,
        solution: stage2.directHit,
        lockedStep: lockedStep ?? null,
        evaluations,
        elapsedMs: performance.now() - t0,
        stage1,
        stage2,
        stage3: null
      };
    }

    // STAGE 3: Slim Down Again to Base-H_i
    const stage3 = convergeWithBaseHi({
      evalObs,
      lockedBase: branch.base,
      lockedStride: branch.stride,
      uLo: stage2.uLo,
      uHi: stage2.uHi,
      initialTerraceSample: stage2.terraceSample
    });

    if (stage3.solved) {
      return {
        solved: true,
        solvedAtStage: 3,
        solution: stage3.solutionX,
        solutionStrideIndex: stage3.solutionU,
        lockedStep: lockedStep ?? null,
        evaluations,
        elapsedMs: performance.now() - t0,
        stage1,
        stage2,
        stage3
      };
    }
  }

  return {
    solved: false,
    reason: 'exhausted_corridors',
    solution: null,
    lockedStep: lockedStep ?? null,
    evaluations,
    elapsedMs: performance.now() - t0,
    stage1
  };
}

// ============================================================================
// 4. WIDE METAL WEBGPU 256-BIT MWN 3-STAGE CASCADE PINHOLE ACCELERATOR
// ============================================================================

function bigIntToMWN8(nBig) {
  const words = new Uint32Array(8);
  let v = nBig < 0n ? 0n : nBig;
  for (let i = 0; i < 8; i++) {
    words[i] = Number(v & 0xffffffffn) >>> 0;
    v >>= 32n;
  }
  return words;
}

function mwn8ToBigInt(words, offset = 0) {
  let acc = 0n;
  for (let i = 7; i >= 0; i--) {
    acc = (acc << 32n) | BigInt(words[offset + i] >>> 0);
  }
  return acc;
}

const CASCADE_PINHOLE_WGSL = /* wgsl */ `
// 256-bit Multi-Word Number (8 x u32 limbs, little-endian) for Wide 3-Stage Pinhole Hunting
alias MWN8 = array<u32, 8>;

struct GateClause {
  a: u32,
  b: u32,
  c: u32,
  modulus: u32,
  gate_target: u32,
  is_active: u32,
  pad0: u32,
  pad1: u32,
};

struct CascadeUniforms {
  mode: u32,            // 1 = Stage 1 Wide Cold-Spot Knockout, 2 = Stage 2 Wide Gloat Sweep, 3 = Stage 3 Wide Base-Hi Sweep
  num_threads: u32,
  gate_start: u32,
  gate_end: u32,
  terrace_shift: u32,
  max_survivors: u32,
  gloat_min_log: f32,
  gloat_max_log: f32,

  base_x: MWN8,
  stride_x: MWN8,
  u_offset: MWN8,
  u_span: MWN8,

  poly_a: MWN8,
  poly_b: MWN8,
  poly_d: MWN8,
  target_bucket: MWN8,

  fine_a: MWN8,
  fine_b: MWN8,
  fine_c: MWN8,
  target_fine: MWN8,
};

struct Stage2BracketAtomics {
  best_under_dist_hi: atomic<u32>,
  best_under_idx: atomic<u32>,
  best_over_dist_hi: atomic<u32>,
  best_over_idx: atomic<u32>,
  terrace_hit_flag: atomic<u32>,
  terrace_hit_idx: atomic<u32>,
  exact_hit_flag: atomic<u32>,
  exact_hit_idx: atomic<u32>,
};

@group(0) @binding(0) var<uniform> uni: CascadeUniforms;
@group(0) @binding(1) var<storage, read> gates: array<GateClause>;
@group(0) @binding(2) var<storage, read_write> survivor_count: atomic<u32>;
@group(0) @binding(3) var<storage, read_write> survivors: array<u32>;
@group(0) @binding(4) var<storage, read_write> s2_state: Stage2BracketAtomics;
@group(0) @binding(5) var<storage, read_write> u_samples: array<MWN8>;
@group(0) @binding(6) var<storage, read_write> solution_out: array<u32, 12>; // [foundFlag, solvedStage, tid, pad, x0..x7]

fn mwn_zero() -> MWN8 {
  return array<u32, 8>(0u, 0u, 0u, 0u, 0u, 0u, 0u, 0u);
}

fn mwn_from_u32(v: u32) -> MWN8 {
  return array<u32, 8>(v, 0u, 0u, 0u, 0u, 0u, 0u, 0u);
}

fn mwn_cmp(a: MWN8, b: MWN8) -> i32 {
  for (var idx: i32 = 7; idx >= 0; idx = idx - 1) {
    let av = a[idx];
    let bv = b[idx];
    if (av < bv) { return -1; }
    if (av > bv) { return 1; }
  }
  return 0;
}

fn mwn_add(a: MWN8, b: MWN8) -> MWN8 {
  var out: MWN8;
  var carry: u32 = 0u;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    let ai = a[i];
    let bi = b[i];
    let s1 = ai + bi;
    let c1 = select(0u, 1u, s1 < ai);
    let s2 = s1 + carry;
    let c2 = select(0u, 1u, s2 < s1);
    out[i] = s2;
    carry = c1 + c2;
  }
  return out;
}

fn mwn_sub(a: MWN8, b: MWN8) -> MWN8 {
  var out: MWN8;
  var borrow: u32 = 0u;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    let ai = a[i];
    let bi = b[i];
    let d1 = ai - bi;
    let b1 = select(0u, 1u, ai < bi);
    let d2 = d1 - borrow;
    let b2 = select(0u, 1u, d1 < borrow);
    out[i] = d2;
    borrow = b1 + b2;
  }
  return out;
}

// 16-bit half-word schoolbook 256x256 -> lower 256-bit MWN8 multiply (zero u64 needed!)
fn mwn_mul(a: MWN8, b: MWN8) -> MWN8 {
  var ha: array<u32, 16>;
  var hb: array<u32, 16>;
  var hc: array<u32, 17>;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    ha[2u * i] = a[i] & 0xFFFFu;
    ha[2u * i + 1u] = a[i] >> 16u;
    hb[2u * i] = b[i] & 0xFFFFu;
    hb[2u * i + 1u] = b[i] >> 16u;
  }
  for (var k: u32 = 0u; k < 17u; k = k + 1u) {
    hc[k] = 0u;
  }
  for (var i: u32 = 0u; i < 16u; i = i + 1u) {
    let av = ha[i];
    if (av == 0u) { continue; }
    var carry: u32 = 0u;
    let j_lim = 16u - i;
    for (var j: u32 = 0u; j < j_lim; j = j + 1u) {
      let prod = av * hb[j] + hc[i + j] + carry;
      hc[i + j] = prod & 0xFFFFu;
      carry = prod >> 16u;
    }
  }
  var out: MWN8;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    out[i] = hc[2u * i] | (hc[2u * i + 1u] << 16u);
  }
  return out;
}

fn mwn_shr(a: MWN8, shift_bits: u32) -> MWN8 {
  if (shift_bits == 0u) { return a; }
  if (shift_bits >= 256u) { return mwn_zero(); }
  let word_shift = shift_bits >> 5u;
  let bit_shift = shift_bits & 31u;
  var out: MWN8;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    let src = i + word_shift;
    if (src >= 8u) {
      out[i] = 0u;
    } else if (bit_shift == 0u) {
      out[i] = a[src];
    } else {
      let lo = a[src] >> bit_shift;
      let hi = select(0u, a[src + 1u] << (32u - bit_shift), src + 1u < 8u);
      out[i] = lo | hi;
    }
  }
  return out;
}

// Overflow-free byte-Horner modulo for any m <= 16,777,215 (2^24 - 1)
fn mwn_mod_u32(val: MWN8, m: u32) -> u32 {
  var rem: u32 = 0u;
  for (var li: i32 = 7; li >= 0; li = li - 1) {
    let w = val[li];
    rem = ((rem << 8u) | ((w >> 24u) & 0xFFu)) % m;
    rem = ((rem << 8u) | ((w >> 16u) & 0xFFu)) % m;
    rem = ((rem << 8u) | ((w >> 8u) & 0xFFu)) % m;
    rem = ((rem << 8u) | (w & 0xFFu)) % m;
  }
  return rem;
}

// Encodes top bit-position + 16-bit mantissa of a non-zero MWN8 into a monotone 32-bit Gloat-ordered rank!
fn mwn_gloat_order_key(d: MWN8) -> u32 {
  for (var li: i32 = 7; li >= 0; li = li - 1) {
    let w = d[li];
    if (w != 0u) {
      let lz = countLeadingZeros(w);
      let bit_idx = u32(li) * 32u + (31u - lz);
      var mant: u32 = 0u;
      if (31u - lz >= 15u) {
        mant = (w >> ((31u - lz) - 15u)) & 0x7FFFu;
      } else {
        let shift_up = 15u - (31u - lz);
        let low_part = select(0u, d[li - 1] >> (32u - shift_up), li > 0);
        mant = ((w << shift_up) | low_part) & 0x7FFFu;
      }
      return (bit_idx << 15u) | mant;
    }
  }
  return 0u;
}

fn eval_terrace_val(x: MWN8) -> MWN8 {
  let x2 = mwn_mul(x, x);
  let ax2 = mwn_mul(uni.poly_a, x2);
  let bx = mwn_mul(uni.poly_b, x);
  let sum = mwn_add(mwn_add(ax2, bx), uni.poly_d);
  return mwn_shr(sum, uni.terrace_shift);
}

fn eval_fine_exact(x: MWN8) -> bool {
  let x2 = mwn_mul(x, x);
  let fx2 = mwn_mul(uni.fine_a, x2);
  let fbx = mwn_mul(uni.fine_b, x);
  let fsum = mwn_add(mwn_add(fx2, fbx), uni.fine_c);
  return mwn_cmp(fsum, uni.target_fine) == 0;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  if (tid >= uni.num_threads) {
    return;
  }

  // ==========================================================================
  // STAGE 1: WIDE PARALLEL G-ADIC COLD-SPOT BASIN KNOCKOUT
  // ==========================================================================
  if (uni.mode == 1u) {
    let u_tid = mwn_from_u32(tid);
    let x = mwn_add(uni.base_x, mwn_mul(u_tid, uni.stride_x));

    var hot: bool = true;
    for (var g: u32 = uni.gate_start; g < uni.gate_end; g = g + 1u) {
      let gc = gates[g];
      if (gc.is_active == 0u) { continue; }
      let m = gc.modulus;
      let xm = mwn_mod_u32(x, m);
      // Safe mod evaluation of (a * xm^2 + b * xm + c) mod m (with xm < 65536 or split)
      let xm2 = (xm * xm) % m;
      let term_a = ((gc.a % m) * xm2) % m;
      let term_b = ((gc.b % m) * xm) % m;
      let poly_m = (term_a + term_b + (gc.c % m)) % m;
      if (poly_m != (gc.gate_target % m)) {
        hot = false;
        break;
      }
    }

    if (hot) {
      let slot = atomicAdd(&survivor_count, 1u);
      if (slot < uni.max_survivors) {
        survivors[slot] = tid;
      }
    }
    return;
  }

  // ==========================================================================
  // STAGE 2: WIDE PARALLEL GLOAT OCTAVE-RUNG CORRIDOR SWEEP
  // ==========================================================================
  if (uni.mode == 2u) {
    let u = u_samples[tid];
    let x = mwn_add(uni.base_x, mwn_mul(u, uni.stride_x));
    let t_val = eval_terrace_val(x);
    let cmp = mwn_cmp(t_val, uni.target_bucket);

    if (cmp == 0) {
      atomicStore(&s2_state.terrace_hit_flag, 1u);
      atomicMin(&s2_state.terrace_hit_idx, tid);
      if (eval_fine_exact(x)) {
        let prev = atomicExchange(&s2_state.exact_hit_flag, 1u);
        if (prev == 0u) {
          solution_out[0] = 1u;
          solution_out[1] = 2u;
          solution_out[2] = tid;
          for (var i: u32 = 0u; i < 8u; i = i + 1u) {
            solution_out[4u + i] = x[i];
          }
        }
      }
    } else if (cmp < 0) {
      // Under targetBucket: larger tid is closer to crossing -> maximize tid via atomicMax!
      atomicMax(&s2_state.best_under_idx, tid);
    } else {
      // Over targetBucket: smaller tid is closer to crossing -> minimize tid via atomicMin!
      atomicMin(&s2_state.best_over_idx, tid);
    }
    return;
  }

  // ==========================================================================
  // STAGE 3: WIDE PARALLEL BASE-H_i HARMONIC MICRO-CONVERGENCE
  // ==========================================================================
  if (uni.mode == 3u) {
    let u = mwn_add(uni.u_offset, mwn_from_u32(tid));
    if (mwn_cmp(u, mwn_add(uni.u_offset, uni.u_span)) > 0) {
      return;
    }
    let x = mwn_add(uni.base_x, mwn_mul(u, uni.stride_x));
    let t_val = eval_terrace_val(x);
    let cmp = mwn_cmp(t_val, uni.target_bucket);

    if (cmp == 0) {
      atomicStore(&s2_state.terrace_hit_flag, 1u);
      atomicMin(&s2_state.terrace_hit_idx, tid);
      if (eval_fine_exact(x)) {
        let prev = atomicExchange(&s2_state.exact_hit_flag, 1u);
        if (prev == 0u) {
          solution_out[0] = 1u;
          solution_out[1] = 3u;
          solution_out[2] = tid;
          for (var i: u32 = 0u; i < 8u; i = i + 1u) {
            solution_out[4u + i] = x[i];
          }
        }
      }
    }
  }
}
`;

/**
 * Wide Metal/WebGPU 256-bit MWN 3-Stage Isolated Branch Pinhole Hunter:
 * Launches multi-million-thread cold-spot knockout dispatches (`Stage 1`),
 * 65,536-thread parallel Gloat `(octave, quantxRung)` sweeps (`Stage 2`),
 * and Base-H_i Hloat harmonic convergence + 262,144-thread micro-volleys (`Stage 3`).
 */
export class GoldenCascadePinholeWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenCascadePinholeWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenCascadePinholeWGSL',
      code: CASCADE_PINHOLE_WGSL
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenCascadePinholePipeline',
      layout: 'auto',
      compute: {
        module: this.module,
        entryPoint: 'main'
      }
    });
  }

  /**
   * Solves a 256-bit compound guarded branch pinhole on the GPU across Stages 1 -> 2 -> 3:
   *   Clause 0 (G-Adic Cold-Spot Gate): For all `g` in `gates`, `(a_g*x^2 + b_g*x + c_g) % m_g == target_g`
   *   Clause 1 (Shifted Terrace)      : `((polyA*x^2 + polyB*x + polyD) >> terraceShift) == targetBucket`
   *   Clause 2 (Exact Inner Pinhole)  : `(fineA*x^2 + fineB*x + fineC) == targetFine`
   */
  async solveCompoundPinholeGPU({
    gates = [],
    polyA = 1n,
    polyB = 0n,
    polyD = 0n,
    terraceShift = 24,
    targetBucket = 0n,
    fineA = 0n,
    fineB = 1n,
    fineC = 0n,
    targetFine = 0n,
    maxSearchBound = 1n << 92n,
    gloatSweepThreads = 65536,
    baseHiBatchThreads = 262144
  }) {
    const t0 = performance.now();
    const dev = this.device;

    // Group coprime gates into wide composite GPU macro-wheels (~300k .. 2.5M threads per wheel!)
    // so every GPU dispatch fires millions of parallel threads across thousands of workgroups!
    const wheelGroups = [];
    let curGroup = [];
    let curWheelProd = 1;
    for (let i = 0; i < gates.length; i++) {
      const m = Number(gates[i].modulus);
      if (curGroup.length > 0 && curWheelProd * m > 2_500_000) {
        wheelGroups.push({ start: i - curGroup.length, end: i, wheelSize: curWheelProd });
        curGroup = [gates[i]];
        curWheelProd = m;
      } else {
        curGroup.push(gates[i]);
        curWheelProd *= m;
      }
    }
    if (curGroup.length > 0) {
      wheelGroups.push({
        start: gates.length - curGroup.length,
        end: gates.length,
        wheelSize: curWheelProd
      });
    }

    // Allocate persistent GPU buffers for the 3-stage cascade
    const UNIFORM_BYTES = 416; // 8 scalar u32/f32 (32B) + 12 x MWN8 (12 * 32B = 384B) = 416B
    const uniformBuf = dev.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    const gateCount = Math.max(1, gates.length);
    const gateWords = new Uint32Array(gateCount * 8);
    for (let i = 0; i < gates.length; i++) {
      gateWords[i * 8 + 0] = Number(gates[i].a ?? 0) >>> 0;
      gateWords[i * 8 + 1] = Number(gates[i].b ?? 1) >>> 0;
      gateWords[i * 8 + 2] = Number(gates[i].c ?? 0) >>> 0;
      gateWords[i * 8 + 3] = Number(gates[i].modulus) >>> 0;
      gateWords[i * 8 + 4] = Number(gates[i].target ?? 0) >>> 0;
      gateWords[i * 8 + 5] = 1;
    }
    const gatesBuf = dev.createBuffer({
      size: gateWords.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(gatesBuf, 0, gateWords);

    const maxSurvivors = 4096;
    const survivorCountBuf = dev.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });
    const survivorsBuf = dev.createBuffer({
      size: maxSurvivors * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    const s2StateBuf = dev.createBuffer({
      size: 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });
    const uSamplesBuf = dev.createBuffer({
      size: gloatSweepThreads * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const solutionBuf = dev.createBuffer({
      size: 48,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });

    const readSmallBuf = dev.createBuffer({
      size: 128,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    const readSurvivorsBuf = dev.createBuffer({
      size: maxSurvivors * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: gatesBuf } },
        { binding: 2, resource: { buffer: survivorCountBuf } },
        { binding: 3, resource: { buffer: survivorsBuf } },
        { binding: 4, resource: { buffer: s2StateBuf } },
        { binding: 5, resource: { buffer: uSamplesBuf } },
        { binding: 6, resource: { buffer: solutionBuf } }
      ]
    });

    const polyAMWN = bigIntToMWN8(BigInt(polyA));
    const polyBMWN = bigIntToMWN8(BigInt(polyB));
    const polyDMWN = bigIntToMWN8(BigInt(polyD));
    const targetBucketMWN = bigIntToMWN8(BigInt(targetBucket));
    const fineAMWN = bigIntToMWN8(BigInt(fineA));
    const fineBMWN = bigIntToMWN8(BigInt(fineB));
    const fineCMWN = bigIntToMWN8(BigInt(fineC));
    const targetFineMWN = bigIntToMWN8(BigInt(targetFine));

    const writeUniforms = ({
      mode,
      numThreads,
      gateStart = 0,
      gateEnd = 0,
      baseX = 0n,
      strideX = 1n,
      uOffset = 0n,
      uSpan = 0n
    }) => {
      const ab = new ArrayBuffer(UNIFORM_BYTES);
      const u32 = new Uint32Array(ab);
      u32[0] = mode >>> 0;
      u32[1] = numThreads >>> 0;
      u32[2] = gateStart >>> 0;
      u32[3] = gateEnd >>> 0;
      u32[4] = terraceShift >>> 0;
      u32[5] = maxSurvivors >>> 0;
      u32.set(bigIntToMWN8(baseX), 8);
      u32.set(bigIntToMWN8(strideX), 16);
      u32.set(bigIntToMWN8(uOffset), 24);
      u32.set(bigIntToMWN8(uSpan), 32);
      u32.set(polyAMWN, 40);
      u32.set(polyBMWN, 48);
      u32.set(polyDMWN, 56);
      u32.set(targetBucketMWN, 64);
      u32.set(fineAMWN, 72);
      u32.set(fineBMWN, 80);
      u32.set(fineCMWN, 88);
      u32.set(targetFineMWN, 96);
      dev.queue.writeBuffer(uniformBuf, 0, ab);
    };

    dev.queue.writeBuffer(solutionBuf, 0, new Uint32Array(12));

    let gpuThreadsLaunched = 0;
    let gpuWorkgroupsDispatched = 0;
    let coldBasinsKnockedOutGPU = 0;

    // ========================================================================
    // GPU STAGE 1: WIDE COMPOSITE COLD-SPOT BASIN KNOCKOUT
    // ========================================================================
    let beam = [{ base: 0n, stride: 1n }];
    for (const wg of wheelGroups) {
      const nextBeam = [];
      for (const branch of beam) {
        const numThreads = wg.wheelSize;
        const numWGs = Math.ceil(numThreads / 256);
        writeUniforms({
          mode: 1,
          numThreads,
          gateStart: wg.start,
          gateEnd: wg.end,
          baseX: branch.base,
          strideX: branch.stride
        });
        dev.queue.writeBuffer(survivorCountBuf, 0, new Uint32Array(4));

        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(numWGs);
        pass.end();
        enc.copyBufferToBuffer(survivorCountBuf, 0, readSmallBuf, 0, 16);
        enc.copyBufferToBuffer(survivorsBuf, 0, readSurvivorsBuf, 0, maxSurvivors * 4);
        dev.queue.submit([enc.finish()]);

        gpuThreadsLaunched += numThreads;
        gpuWorkgroupsDispatched += numWGs;

        await Promise.all([
          readSmallBuf.mapAsync(GPUMapMode.READ),
          readSurvivorsBuf.mapAsync(GPUMapMode.READ)
        ]);
        const count = Math.min(maxSurvivors, new Uint32Array(readSmallBuf.getMappedRange(0, 16))[0]);
        const survIdx = Array.from(new Uint32Array(readSurvivorsBuf.getMappedRange(0, count * 4)));
        readSmallBuf.unmap();
        readSurvivorsBuf.unmap();

        coldBasinsKnockedOutGPU += numThreads - count;
        for (const tid of survIdx) {
          nextBeam.push({
            base: branch.base + BigInt(tid) * branch.stride,
            stride: branch.stride * BigInt(numThreads)
          });
        }
      }
      beam = nextBeam;
      if (beam.length === 0) break;
    }

    const destroyAll = () => {
      for (const b of [
        uniformBuf,
        gatesBuf,
        survivorCountBuf,
        survivorsBuf,
        s2StateBuf,
        uSamplesBuf,
        solutionBuf,
        readSmallBuf,
        readSurvivorsBuf
      ]) {
        b.destroy();
      }
    };

    if (beam.length === 0) {
      destroyAll();
      return {
        solved: false,
        reason: 'gpu_stage1_proved_unreachable',
        solution: null,
        gpuThreadsLaunched,
        gpuWorkgroupsDispatched,
        coldBasinsKnockedOutGPU,
        elapsedMs: performance.now() - t0
      };
    }

    // Helper for CPU evaluation of terrace along `x(u)` during Base-H_i edge pinch between wide GPU sweeps
    const evalTerraceCPU = (x) => ((BigInt(polyA) * x * x + BigInt(polyB) * x + BigInt(polyD)) >> BigInt(terraceShift));

    // ========================================================================
    // GPU STAGE 2 (WIDE 65,536-THREAD GLOAT SWEEP) & STAGE 3 (262,144-THREAD BASE-H_i VOLLEY)
    // ========================================================================
    for (const branch of beam) {
      const maxU = (BigInt(maxSearchBound) - branch.base) / branch.stride;
      let uLo = 0n;
      let uHi = maxU;
      let terraceSeedU = null;

      // 2 rounds of 65,536-thread Gloat Octave + Harmonic-Rung GPU Sweep slimming 2^60 -> < 2^18!
      const uSampleWords = new Uint32Array(gloatSweepThreads * 8);
      const uTableBig = new Array(gloatSweepThreads);

      for (let gRound = 0; gRound < 2 && uHi - uLo > BigInt(baseHiBatchThreads); gRound++) {
        const span = uHi - uLo;
        const maxOct = Math.log(Math.max(2, bigIntToApproxFloat(span))) / LOG_PHI;

        for (let tid = 0; tid < gloatSweepThreads; tid++) {
          let uVal;
          if (tid === 0) {
            uVal = uLo;
          } else if (tid === gloatSweepThreads - 1) {
            uVal = uHi;
          } else if (gRound === 0) {
            // Round 0: Full Golden Gloat Octave-Rung distribution `decodeGloat` across [0, span]!
            const tLogPhi = (tid / (gloatSweepThreads - 1)) * maxOct;
            const gWord = encodeGloat(Math.pow(PHI, Math.min(400, tLogPhi)));
            const off =
              tLogPhi <= 400
                ? floatToClampedBigInt(decodeGloat(gWord) - 1.0, 0n, span)
                : floatToClampedBigInt(Math.exp(tLogPhi * LOG_PHI), 0n, span);
            uVal = uLo + off;
          } else {
            // Round 1: Sub-octave Gloat harmonic-rung grid across narrowed [uLo, uHi]
            const alpha = tid / (gloatSweepThreads - 1);
            const gFrac = (Math.pow(PHI, alpha) - 1.0) / (PHI - 1.0);
            uVal = uLo + floatToClampedBigInt(bigIntToApproxFloat(span) * gFrac, 0n, span);
          }
          // Enforce monotonicity of uTableBig so atomicMax(under) & atomicMin(over) bracket cleanly!
          if (tid > 0 && uVal < uTableBig[tid - 1]) uVal = uTableBig[tid - 1];
          uTableBig[tid] = uVal;
          uSampleWords.set(bigIntToMWN8(uVal), tid * 8);
        }

        dev.queue.writeBuffer(uSamplesBuf, 0, uSampleWords);
        // Init Stage2BracketAtomics: best_under_idx = 0, best_over_idx = gloatSweepThreads - 1, terrace_hit_idx = 0xFFFFFFFF
        const s2Init = new Uint32Array([
          0,
          0,
          0xffffffff,
          gloatSweepThreads - 1,
          0,
          0xffffffff,
          0,
          0xffffffff
        ]);
        dev.queue.writeBuffer(s2StateBuf, 0, s2Init);
        writeUniforms({
          mode: 2,
          numThreads: gloatSweepThreads,
          baseX: branch.base,
          strideX: branch.stride
        });

        const numWGs = Math.ceil(gloatSweepThreads / 256);
        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(numWGs);
        pass.end();
        enc.copyBufferToBuffer(s2StateBuf, 0, readSmallBuf, 0, 32);
        enc.copyBufferToBuffer(solutionBuf, 0, readSmallBuf, 64, 48);
        dev.queue.submit([enc.finish()]);

        gpuThreadsLaunched += gloatSweepThreads;
        gpuWorkgroupsDispatched += numWGs;

        await readSmallBuf.mapAsync(GPUMapMode.READ);
        const mapped = new Uint32Array(readSmallBuf.getMappedRange(0, 112));
        const underIdx = mapped[1];
        const overIdx = mapped[3];
        const terraceFlag = mapped[4];
        const terraceIdx = mapped[5];
        const foundFlag = mapped[16];
        const solvedStage = mapped[17];
        const solX = foundFlag ? mwn8ToBigInt(mapped, 20) : null;
        readSmallBuf.unmap();

        if (foundFlag) {
          destroyAll();
          return {
            solved: true,
            solvedAtStage: solvedStage,
            solution: solX,
            lockedBase: branch.base,
            lockedStride: branch.stride,
            gpuThreadsLaunched,
            gpuWorkgroupsDispatched,
            coldBasinsKnockedOutGPU,
            elapsedMs: performance.now() - t0
          };
        }

        if (terraceFlag && terraceIdx < gloatSweepThreads) {
          terraceSeedU = uTableBig[terraceIdx];
          uLo = uTableBig[Math.max(0, underIdx)];
          uHi = uTableBig[Math.min(gloatSweepThreads - 1, overIdx)];
          break;
        }

        uLo = uTableBig[Math.max(0, underIdx)];
        uHi = uTableBig[Math.min(gloatSweepThreads - 1, Math.max(underIdx + 1, overIdx))];
      }

      // Stage 3A: Base-H_i ("Hloat") Harmonic-Secant Collapse onto the exact terrace `[tLo, tHi]`
      // when `[uLo, uHi]` is still wider than one 262,144-thread GPU Stage 3 micro-volley!
      const tTarget = BigInt(targetBucket);
      while (terraceSeedU === null && uHi - uLo > BigInt(baseHiBatchThreads)) {
        const xLo = branch.base + uLo * branch.stride;
        const xHi = branch.base + uHi * branch.stride;
        const vLo = evalTerraceCPU(xLo) - tTarget;
        const vHi = evalTerraceCPU(xHi) - tTarget;
        if (vLo === 0n) {
          terraceSeedU = uLo;
          break;
        }
        if (vHi === 0n) {
          terraceSeedU = uHi;
          break;
        }
        const span = uHi - uLo;
        const fLo = bigIntToApproxFloat(absBig(vLo));
        const fHi = bigIntToApproxFloat(absBig(vHi));
        const w = Math.max(0.08, Math.min(0.92, fLo / Math.max(1e-30, fLo + fHi)));
        const uPivot = uLo + floatToClampedBigInt(bigIntToApproxFloat(span) * w, 1n, span - 1n);
        const spokes = generateBaseHiHarmonicProbes(uLo, uHi, uPivot, 8);

        let prevU = uLo;
        let prevV = vLo;
        for (const uS of spokes) {
          const vS = evalTerraceCPU(branch.base + uS * branch.stride) - tTarget;
          if (vS === 0n) {
            terraceSeedU = uS;
            break;
          }
          if ((prevV < 0n && vS > 0n) || (prevV > 0n && vS < 0n)) {
            uLo = prevU;
            uHi = uS;
            break;
          }
          prevU = uS;
          prevV = vS;
        }
      }

      // Pinch exact terrace boundaries `[tLo, tHi]` via Base-H_i edge lock if terraceSeedU was found
      let scanStart = uLo;
      let scanEnd = uHi;
      if (terraceSeedU !== null) {
        let lOut = uLo;
        let lIn = terraceSeedU;
        while (lIn - lOut > 1n && evalTerraceCPU(branch.base + lOut * branch.stride) !== tTarget) {
          const mid = (lOut + lIn) >> 1n;
          if (evalTerraceCPU(branch.base + mid * branch.stride) === tTarget) lIn = mid;
          else lOut = mid;
        }
        scanStart = evalTerraceCPU(branch.base + lOut * branch.stride) === tTarget ? lOut : lIn;

        let rIn = terraceSeedU;
        let rOut = uHi;
        while (rOut - rIn > 1n && evalTerraceCPU(branch.base + rOut * branch.stride) !== tTarget) {
          const mid = (rIn + rOut) >> 1n;
          if (evalTerraceCPU(branch.base + mid * branch.stride) === tTarget) rIn = mid;
          else rOut = mid;
        }
        scanEnd = evalTerraceCPU(branch.base + rOut * branch.stride) === tTarget ? rOut : rIn;
      }

      // Stage 3B: Wide 262,144-Thread GPU Base-H_i Least-Reaches Micro-Volley across `[scanStart, scanEnd]`!
      for (let cur = scanStart; cur <= scanEnd; cur += BigInt(baseHiBatchThreads)) {
        const rem = scanEnd - cur + 1n;
        const count = Number(rem < BigInt(baseHiBatchThreads) ? rem : BigInt(baseHiBatchThreads));
        const numWGs = Math.ceil(count / 256);

        writeUniforms({
          mode: 3,
          numThreads: count,
          baseX: branch.base,
          strideX: branch.stride,
          uOffset: cur,
          uSpan: BigInt(count - 1)
        });

        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(numWGs);
        pass.end();
        enc.copyBufferToBuffer(solutionBuf, 0, readSmallBuf, 64, 48);
        dev.queue.submit([enc.finish()]);

        gpuThreadsLaunched += count;
        gpuWorkgroupsDispatched += numWGs;

        await readSmallBuf.mapAsync(GPUMapMode.READ);
        const mapped = new Uint32Array(readSmallBuf.getMappedRange(64, 48));
        const foundFlag = mapped[0];
        const solX = foundFlag ? mwn8ToBigInt(mapped, 4) : null;
        readSmallBuf.unmap();

        if (foundFlag) {
          destroyAll();
          return {
            solved: true,
            solvedAtStage: 3,
            solution: solX,
            lockedBase: branch.base,
            lockedStride: branch.stride,
            terraceSpanStrides: scanEnd - scanStart + 1n,
            gpuThreadsLaunched,
            gpuWorkgroupsDispatched,
            coldBasinsKnockedOutGPU,
            elapsedMs: performance.now() - t0
          };
        }
      }
    }

    destroyAll();
    return {
      solved: false,
      reason: 'gpu_stage3_exhausted',
      solution: null,
      gpuThreadsLaunched,
      gpuWorkgroupsDispatched,
      coldBasinsKnockedOutGPU,
      elapsedMs: performance.now() - t0
    };
  }
}
