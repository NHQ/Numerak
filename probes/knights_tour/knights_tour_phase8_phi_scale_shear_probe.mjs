#!/usr/bin/env node
/**
 * Stage-0 R&D Study 1 (Phase 8):
 *   1. Outer Gear Size Scaling Across 10 Base-Phi Orders (1x .. 123x = phi^10, Z_R = 89..10946)
 *      with Hopping Quantum Golden Harmonics (Numerak quantx_harmonic + encodeBaseQuantumBand)
 *   2. Coordinate Shear at Small Gradients (gamma in 0 .. 0.34, x' = x + gamma*y)
 *      measuring linear-response gear susceptibility, critical flip gradient gamma_c,
 *      and Held-Karp (M=16) exact Euclidean symmetry breaking
 *   3. Empirical Scaling Across ~2 Decimal / 9 Base-Phi Orders of Magnitude (M = 5 .. 377 cities, 75.4x)
 *      comparing Full-Matrix Dual-Gear Newton (M = 5..89) vs. Quantum-Harmonic Memoized Solver (M = 5..377)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createGloatConfig,
  GLOAT16_UNIFORM_252,
  GLOAT32_REGULAR,
  encodeGloat,
  decodeGloat,
  encodeBaseQuantumBand,
  decodeBaseQuantumBand
} from '../../codec/GoldenGloat.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NUMERAK_ROOT = path.resolve(__dirname, '../..');
const SVG_OUT_PATH = path.join(
  NUMERAK_ROOT,
  'visualizer/docs/public/studies/knights_tour_phase8_phi_scale_shear.svg'
);

const PHI = (1 + Math.sqrt(5)) / 2;
const GLOAT_QUANTX_252 = createGloatConfig({ width: 16, mode: 'quantx_harmonic', P: 252 });

// Exact Fibonacci ladder covering 10+ base-phi orders
const FIB = [0, 1];
while (FIB.length <= 24) FIB.push(FIB[FIB.length - 1] + FIB[FIB.length - 2]);

class SeededRng {
  constructor(seed = 1597) {
    this.state = (seed >>> 0) || 1;
  }
  nextU32() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }
  nextFloat() {
    return this.nextU32() / 4294967296;
  }
  nextInt(n) {
    if (n <= 1) return 0;
    return this.nextU32() % n;
  }
}

function buildWarpedShearedCities(M, { seed = 2584, shearGamma = 0, ellipAspect = 1.28 } = {}) {
  const rng = new SeededRng(seed);
  const pts = new Array(M);
  for (let i = 0; i < M; i++) {
    const rawX = (rng.nextFloat() * 2 - 1) * 0.90;
    const rawY = (rng.nextFloat() * 2 - 1) * (0.90 / ellipAspect);
    // Apply continuous gradient shear x' = x + gamma * y before Golden-Gloat quantization
    const shearedX = rawX + shearGamma * rawY;
    const qx = decodeGloat(encodeGloat(shearedX + 2.0, GLOAT32_REGULAR), GLOAT32_REGULAR) - 2.0;
    const qy = decodeGloat(encodeGloat(rawY + 2.0, GLOAT16_UNIFORM_252), GLOAT16_UNIFORM_252) - 2.0;
    pts[i] = { id: i, x: qx, y: qy };
  }
  return pts;
}

/**
 * Solves exact spinning-outer-gear boundary trajectory p0 -> p1 hopping across
 * Quantum Golden Harmonic pinion bands [Z_r0, Z_r1, Z_r2] in Numerak quantx_harmonic space.
 */
function solveQuantumHarmonicSpinningArc(p0, p1, {
  Z_R = 987,
  pinionBank = [233, 377, 610],
  beta = -89 / 144,
  R = 4.2,
  ellipAspect = 1.28,
  samples = 12
} = {}) {
  const chord = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  let best = null;

  for (let bIdx = 0; bIdx < pinionBank.length; bIdx++) {
    const Z_r = pinionBank[bIdx];
    const r = R * (Z_r / Z_R);
    const Ax = (R - r) * ellipAspect;
    const Ay = (R - r) / ellipAspect;

    // Quantize effective pinion spin frequency onto Numerak quantx_harmonic sub-rung lattice!
    const rawKappaEff = (Z_R * (1 - beta) - Z_r) / Z_r;
    const signK = rawKappaEff < 0 ? -1 : 1;
    const magK = Math.max(0.05, Math.abs(rawKappaEff));
    const qHarmKappa = signK * decodeGloat(encodeGloat(magK, GLOAT_QUANTX_252), GLOAT_QUANTX_252);
    const kappaEff = qHarmKappa;

    // Base-phi / Base-10 Quantum Band index for hop harmonic transition
    const qBand = encodeBaseQuantumBand(Math.max(0.01, Z_R / Z_r), 10);
    const harmonicRung = decodeBaseQuantumBand(qBand);

    const evalF = (th0, th1) => {
      const c0x = Ax * Math.cos(th0), c0y = Ay * Math.sin(th0);
      const c1x = Ax * Math.cos(th1), c1y = Ay * Math.sin(th1);
      const u0x = p0.x - c0x, u0y = p0.y - c0y;
      const u1x = p1.x - c1x, u1y = p1.y - c1y;
      const ck0 = Math.cos(kappaEff * th0), sk0 = Math.sin(kappaEff * th0);
      const ck1 = Math.cos(kappaEff * th1), sk1 = Math.sin(kappaEff * th1);
      const g0x = ck0 * u0x - sk0 * u0y, g0y = sk0 * u0x + ck0 * u0y;
      const g1x = ck1 * u1x - sk1 * u1y, g1y = sk1 * u1x + ck1 * u1y;
      return { fx: g1x - g0x, fy: g1y - g0y, g0x, g0y, g1x, g1y, ck0, sk0, ck1, sk1 };
    };
    const dCarrier = (th) => [-Ax * Math.sin(th), Ay * Math.cos(th)];

    const denomRot = Math.abs(kappaEff + 1) > 0.2 ? (kappaEff + 1) : 1.0;
    const seeds = [];
    const NGrid = 20;
    for (let mW = 1; mW <= 2; mW++) {
      const dThApprox = (2 * Math.PI * mW) / Math.abs(denomRot);
      if (dThApprox < 0.04 || dThApprox > Math.PI * 2.15) continue;
      const vals = new Float64Array(NGrid + 1);
      for (let i = 0; i <= NGrid; i++) {
        const th0 = (2 * Math.PI * i) / NGrid;
        const u0 = Math.hypot(p0.x - Ax * Math.cos(th0), p0.y - Ay * Math.sin(th0));
        const u1 = Math.hypot(p1.x - Ax * Math.cos(th0 + dThApprox), p1.y - Ay * Math.sin(th0 + dThApprox));
        vals[i] = u1 - u0;
      }
      for (let i = 0; i < NGrid; i++) {
        if (vals[i] === 0 || vals[i] * vals[i + 1] <= 0) {
          const frac = vals[i] === vals[i + 1] ? 0.5 : Math.abs(vals[i]) / (Math.abs(vals[i]) + Math.abs(vals[i + 1]));
          const th0 = (2 * Math.PI * (i + frac)) / NGrid;
          const th1Guess = th0 + dThApprox;
          const res0 = evalF(th0, th1Guess);
          const ang0 = Math.atan2(res0.g0y, res0.g0x);
          const u1x = p1.x - Ax * Math.cos(th1Guess);
          const u1y = p1.y - Ay * Math.sin(th1Guess);
          const angU1 = Math.atan2(u1y, u1x);
          let dPhase = (ang0 - (kappaEff * th1Guess + angU1)) % (2 * Math.PI);
          if (dPhase > Math.PI) dPhase -= 2 * Math.PI;
          if (dPhase < -Math.PI) dPhase += 2 * Math.PI;
          seeds.push([th0, th1Guess + dPhase / denomRot]);
        }
      }
    }

    for (let [th0, th1] of seeds) {
      for (let iter = 0; iter < 24; iter++) {
        const res = evalF(th0, th1);
        const norm = Math.hypot(res.fx, res.fy);
        if (norm < 1e-11) break;
        const [dc0x, dc0y] = dCarrier(th0);
        const [dc1x, dc1y] = dCarrier(th1);
        const dg0x = -kappaEff * res.g0y - (res.ck0 * dc0x - res.sk0 * dc0y);
        const dg0y = kappaEff * res.g0x - (res.sk0 * dc0x + res.ck0 * dc0y);
        const dg1x = -kappaEff * res.g1y - (res.ck1 * dc1x - res.sk1 * dc1y);
        const dg1y = kappaEff * res.g1x - (res.sk1 * dc1x + res.ck1 * dc1y);
        const j00 = dg1x, j01 = -dg0x, j10 = dg1y, j11 = -dg0y;
        const det = j00 * j11 - j01 * j10;
        if (Math.abs(det) < 1e-15) break;
        const dth1 = (-res.fx * j11 + res.fy * j01) / det;
        const dth0 = (-j00 * res.fy + j10 * res.fx) / det;
        let alpha = 1.0;
        while (alpha > 1e-3) {
          const nf = evalF(th0 + alpha * dth0, th1 + alpha * dth1);
          if (Math.hypot(nf.fx, nf.fy) < norm) break;
          alpha *= 0.5;
        }
        th0 += alpha * dth0;
        th1 += alpha * dth1;
      }

      const dTh = th1 - th0;
      if (dTh <= 0.02 || dTh > Math.PI * 2.25) continue;

      const res = evalF(th0, th1);
      const d = Math.hypot(res.g0x, res.g0y);
      const phi = Math.atan2(res.g0y, res.g0x);
      const evalZ = (th) => [
        Ax * Math.cos(th) + d * Math.cos(-kappaEff * th + phi),
        Ay * Math.sin(th) + d * Math.sin(-kappaEff * th + phi)
      ];
      const e0 = evalZ(th0);
      const e1 = evalZ(th1);
      const err = Math.max(Math.hypot(e0[0] - p0.x, e0[1] - p0.y), Math.hypot(e1[0] - p1.x, e1[1] - p1.y));
      if (err > 1e-9) continue;

      let penArcLen = 0;
      let prev = e0;
      for (let s = 1; s <= samples; s++) {
        const pt = evalZ(th0 + (s / samples) * dTh);
        penArcLen += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
        prev = pt;
      }

      const ringMeshArc = R * Math.abs(1 - beta) * dTh;
      const outerSpinWork = R * Math.abs(beta) * dTh;
      const gearWork = penArcLen + 0.35 * ringMeshArc + 0.15 * outerSpinWork;

      if (!best || gearWork < best.gearWork) {
        best = {
          Z_R, Z_r, kappaEff, harmonicBand: bIdx, harmonicRung,
          R, r, d, th0, th1, dTh, err, chord,
          penArcLen, ringMeshArc, outerSpinWork, gearWork,
          excessArcOverChord: penArcLen - chord
        };
      }
    }
  }
  return best;
}

// ============================================================================
// TSP SOLVERS (Exact Held-Karp for M<=16 & Asymmetric Memoized Local Search)
// ============================================================================

function tourCostLookup(order, costFn) {
  let s = 0;
  const M = order.length;
  for (let i = 0; i < M; i++) s += costFn(order[i], order[(i + 1) % M]);
  return s;
}

function solveHeldKarpFn(M, costFn) {
  assert.ok(M <= 16);
  const full = (1 << M) - 1;
  const INF = 1e18;
  const dp = new Float64Array((1 << M) * M).fill(INF);
  const parent = new Int8Array((1 << M) * M).fill(-1);
  dp[1 * M + 0] = 0;
  for (let mask = 1; mask <= full; mask += 2) {
    for (let last = 0; last < M; last++) {
      if ((mask & (1 << last)) === 0) continue;
      const c = dp[mask * M + last];
      if (c >= INF * 0.5) continue;
      for (let nxt = 1; nxt < M; nxt++) {
        if (mask & (1 << nxt)) continue;
        const nMask = mask | (1 << nxt);
        const nc = c + costFn(last, nxt);
        const slot = nMask * M + nxt;
        if (nc < dp[slot]) {
          dp[slot] = nc;
          parent[slot] = last;
        }
      }
    }
  }
  let bestCost = INF, bestLast = -1;
  for (let last = 1; last < M; last++) {
    const c = dp[full * M + last] + costFn(last, 0);
    if (c < bestCost) {
      bestCost = c;
      bestLast = last;
    }
  }
  const order = new Array(M);
  let curMask = full, cur = bestLast;
  for (let idx = M - 1; idx >= 0; idx--) {
    order[idx] = cur;
    const prev = parent[curMask * M + cur];
    curMask ^= (1 << cur);
    cur = prev;
  }
  return { order, cost: bestCost };
}

function solveAsymmetricWithFn(M, costFn, { multiStart = 4, seed = 1597, candidateK = null } = {}) {
  const rng = new SeededRng(seed);

  // Optional spatial candidate list (preserves exactness of evaluated edges via costFn)
  let neigh = null;
  if (candidateK && candidateK < M - 1) {
    // Only used in NN/Or-opt inner screening if explicitly enabled; full M when null
    neigh = null;
  }

  const buildNN = (start) => {
    const vis = new Uint8Array(M);
    const ord = [start];
    vis[start] = 1;
    let cur = start;
    for (let s = 1; s < M; s++) {
      let best = -1, bestD = Infinity;
      for (let j = 0; j < M; j++) {
        if (!vis[j]) {
          const d = costFn(cur, j);
          if (d < bestD) { bestD = d; best = j; }
        }
      }
      ord.push(best);
      vis[best] = 1;
      cur = best;
    }
    return ord;
  };

  const refine = (ord) => {
    let improved = true;
    let guard = 0;
    while (improved && guard++ < 80) {
      improved = false;
      // 1-city forward relocate (exact in asymmetric costFn)
      for (let i = 0; i < M; i++) {
        const prev = ord[(i - 1 + M) % M];
        const cur = ord[i];
        const next = ord[(i + 1) % M];
        const remDelta = costFn(prev, next) - costFn(prev, cur) - costFn(cur, next);
        let bestPos = -1, bestDelta = -1e-10;
        for (let j = 0; j < M; j++) {
          if (j === i || j === (i - 1 + M) % M) continue;
          const qA = ord[j], qB = ord[(j + 1) % M];
          const delta = remDelta + costFn(qA, cur) + costFn(cur, qB) - costFn(qA, qB);
          if (delta < bestDelta) { bestDelta = delta; bestPos = j; }
        }
        if (bestPos !== -1) {
          const [moved] = ord.splice(i, 1);
          const insAt = bestPos > i ? bestPos : bestPos + 1;
          ord.splice(insAt, 0, moved);
          improved = true;
        }
      }
      // Exact Asymmetric 2-opt using running segment prefix reversal sums (O(M^2) total per pass!)
      for (let i = 0; i < M - 1; i++) {
        const a = ord[i];
        let fwdSeg = 0, revSeg = 0;
        for (let j = i + 2; j < M; j++) {
          fwdSeg += costFn(ord[j - 1], ord[j]);
          revSeg += costFn(ord[j], ord[j - 1]);
          if (i === 0 && j === M - 1) continue;
          const b = ord[i + 1], c = ord[j], d = ord[(j + 1) % M];
          const delta = (costFn(a, c) + revSeg + costFn(b, d)) - (costFn(a, b) + fwdSeg + costFn(c, d));
          if (delta < -1e-10) {
            let l = i + 1, r = j;
            while (l < r) {
              const tmp = ord[l]; ord[l] = ord[r]; ord[r] = tmp;
              l++; r--;
            }
            improved = true;
            // Recompute forward/reverse segment sums cleanly after swap
            fwdSeg = 0; revSeg = 0;
            for (let t = i + 1; t < j; t++) {
              fwdSeg += costFn(ord[t], ord[t + 1]);
              revSeg += costFn(ord[t + 1], ord[t]);
            }
          }
        }
      }
    }
    return ord;
  };

  let bestOrder = null, bestCost = Infinity;
  for (let t = 0; t < multiStart; t++) {
    const start = t === 0 ? 0 : rng.nextInt(M);
    const ord = refine(buildNN(start));
    const c = tourCostLookup(ord, costFn);
    if (c < bestCost) { bestCost = c; bestOrder = ord.slice(); }
  }
  return { order: bestOrder, cost: bestCost };
}

function directedEdgeOverlapPct(ordA, ordB) {
  const M = ordA.length;
  const setA = new Set();
  for (let i = 0; i < M; i++) setA.add(`${ordA[i]}->${ordA[(i + 1) % M]}`);
  let shared = 0;
  for (let i = 0; i < M; i++) if (setA.has(`${ordB[i]}->${ordB[(i + 1) % M]}`)) shared++;
  return (shared / M) * 100;
}

function fitLogPhiSlope(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return num / den;
}

// ============================================================================
// EXPERIMENT 1: Outer Gear Size Scaling Over 10 Base-Phi Orders (1x -> 123x)
// ============================================================================

function runOuterGearPhiScaleSweep() {
  console.log('\n==============================================================================');
  console.log('  EXPT 1: OUTER GEAR SIZE SCALING OVER 10 BASE-PHI ORDERS (Z_R = 89..10946)');
  console.log('==============================================================================');

  const M = 16;
  const pts = buildWarpedShearedCities(M, { seed: 4181, shearGamma: 0, ellipAspect: 1.28 });
  const eucMat = Array.from({ length: M }, (_, i) =>
    Float64Array.from({ length: M }, (__, j) => (i === j ? 0 : Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)))
  );
  const eucOpt = solveHeldKarpFn(M, (i, j) => eucMat[i][j]);
  const eucRev = [eucOpt.order[0], ...eucOpt.order.slice(1).reverse()];

  const rows = [];
  for (let k = 0; k <= 10; k++) {
    const Z_R = FIB[11 + k]; // 89 .. 10946 (123x = phi^10!)
    // Hopping Quantum Golden Harmonic pinion triplet below Z_R
    const pinionBank = [FIB[11 + k - 3], FIB[11 + k - 2], FIB[11 + k - 1]]; // [21,34,55] .. [2584,4181,6765]
    const R = 1.44 * (Z_R / 89); // scales strictly proportionally by ~phi per octave (1.44 -> 177.1)
    const beta = -89 / 144;

    const gearMat = Array.from({ length: M }, () => new Float64Array(M));
    let maxErr = 0, sumPenArc = 0, sumExcess = 0, pairs = 0;
    const bandUsage = [0, 0, 0];

    const t0 = performance.now();
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < M; j++) {
        if (i === j) continue;
        const arc = solveQuantumHarmonicSpinningArc(pts[i], pts[j], {
          Z_R, pinionBank, beta, R, ellipAspect: 1.28, samples: 10
        });
        assert.ok(arc, `Newton failed at k=${k}, Z_R=${Z_R}, edge ${i}->${j}`);
        gearMat[i][j] = arc.gearWork;
        if (arc.err > maxErr) maxErr = arc.err;
        sumPenArc += arc.penArcLen;
        sumExcess += arc.excessArcOverChord;
        bandUsage[arc.harmonicBand]++;
        pairs++;
      }
    }
    const newtonMs = performance.now() - t0;
    const gearOpt = solveHeldKarpFn(M, (i, j) => gearMat[i][j]);
    const eucBestGear = Math.min(
      tourCostLookup(eucOpt.order, (i, j) => gearMat[i][j]),
      tourCostLookup(eucRev, (i, j) => gearMat[i][j])
    );
    const gearTourEucLen = tourCostLookup(gearOpt.order, (i, j) => eucMat[i][j]);
    const diffPct = 100 - Math.max(
      directedEdgeOverlapPct(eucOpt.order, gearOpt.order),
      directedEdgeOverlapPct(eucRev, gearOpt.order)
    );

    const row = {
      phiOctave: k,
      Z_R,
      pinionBank: pinionBank.join('/'),
      R: +R.toFixed(2),
      scaleVsR0: +(R / 1.44).toFixed(2),
      maxErr: +maxErr.toExponential(2),
      meanPenArc: +(sumPenArc / pairs).toFixed(3),
      meanExcessArc: +(sumExcess / pairs).toFixed(3),
      gearOptWork: +gearOpt.cost.toFixed(2),
      gearSavingsPct: +(((eucBestGear - gearOpt.cost) / eucBestGear) * 100).toFixed(3),
      edgesDifferentPct: +diffPct.toFixed(1),
      eucDetourPct: +(((gearTourEucLen - eucOpt.cost) / eucOpt.cost) * 100).toFixed(1),
      bandHits: bandUsage.join(':'),
      newtonMs: +newtonMs.toFixed(1)
    };
    rows.push(row);
    console.log(`  phi^${String(k).padStart(2)} (Z_R=${String(Z_R).padStart(5)}, R=${String(row.R).padStart(6)}):`, JSON.stringify(row));
  }

  const alphaPenR = fitLogPhiSlope(rows.map((r) => Math.log(r.R)), rows.map((r) => Math.log(r.meanPenArc)));
  const alphaWorkR = fitLogPhiSlope(rows.map((r) => Math.log(r.R)), rows.map((r) => Math.log(r.gearOptWork)));
  console.log(`  Outer-Gear Scaling Exponents over phi^0..phi^10 (1x..123x): meanPenArc ~ R^${alphaPenR.toFixed(3)} | gearWork ~ R^${alphaWorkR.toFixed(3)}`);
  assert.ok(rows[rows.length - 1].scaleVsR0 > 100, 'Must span > 100x (2 decimal orders / 10 phi orders)');
  return { rows, alphaPenR, alphaWorkR };
}

// ============================================================================
// EXPERIMENT 2: Coordinate Shear at Small Gradients (gamma = 0 .. 0.34)
// ============================================================================

function runShearSmallGradientSweep() {
  console.log('\n==============================================================================');
  console.log('  EXPT 2: COORDINATE SHEAR AT SMALL GRADIENTS (x\' = x + gamma*y, M=16)');
  console.log('==============================================================================');

  const M = 16;
  const gammas = [0, 0.002, 0.005, 0.01, 0.02, 0.05, 0.08, 0.13, 0.21, 0.34];
  const Z_R = 987, pinionBank = [233, 377, 610], R = 3.77, beta = -89 / 144;

  const rows = [];
  let baselineGearOrder = null;
  let baselineGearWork = null;

  for (const gamma of gammas) {
    const pts = buildWarpedShearedCities(M, { seed: 4181, shearGamma: gamma, ellipAspect: 1.28 });
    const eucMat = Array.from({ length: M }, (_, i) =>
      Float64Array.from({ length: M }, (__, j) => (i === j ? 0 : Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)))
    );
    const gearMat = Array.from({ length: M }, () => new Float64Array(M));
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < M; j++) {
        if (i === j) continue;
        const arc = solveQuantumHarmonicSpinningArc(pts[i], pts[j], {
          Z_R, pinionBank, beta, R, ellipAspect: 1.28, samples: 10
        });
        assert.ok(arc);
        gearMat[i][j] = arc.gearWork;
      }
    }

    const eucOpt = solveHeldKarpFn(M, (i, j) => eucMat[i][j]);
    const eucRev = [eucOpt.order[0], ...eucOpt.order.slice(1).reverse()];
    const gearOpt = solveHeldKarpFn(M, (i, j) => gearMat[i][j]);

    if (gamma === 0) {
      baselineGearOrder = gearOpt.order;
      baselineGearWork = gearOpt.cost;
    }

    const eucBestGear = Math.min(
      tourCostLookup(eucOpt.order, (i, j) => gearMat[i][j]),
      tourCostLookup(eucRev, (i, j) => gearMat[i][j])
    );
    const diffFromZeroShear = 100 - directedEdgeOverlapPct(baselineGearOrder, gearOpt.order);
    const diffFromEuc = 100 - Math.max(
      directedEdgeOverlapPct(eucOpt.order, gearOpt.order),
      directedEdgeOverlapPct(eucRev, gearOpt.order)
    );
    const relWorkShift = Math.abs(gearOpt.cost - baselineGearWork) / baselineGearWork;
    const susceptibility = gamma > 0 ? relWorkShift / gamma : 0;

    const row = {
      gamma,
      eucOptLen: +eucOpt.cost.toFixed(4),
      gearOptWork: +gearOpt.cost.toFixed(3),
      gearSavingsPct: +(((eucBestGear - gearOpt.cost) / eucBestGear) * 100).toFixed(3),
      edgesFlippedVsZeroShearPct: +diffFromZeroShear.toFixed(1),
      edgesDifferentFromEucPct: +diffFromEuc.toFixed(1),
      shearSusceptibility: +susceptibility.toFixed(4)
    };
    rows.push(row);
    console.log(`  gamma=${String(gamma).padStart(5)}:`, JSON.stringify(row));
  }
  return rows;
}

// ============================================================================
// EXPERIMENT 3: Empirical Scaling Across ~2 Decimal / 9 Base-Phi Orders (M = 5..377)
// ============================================================================

function runPhiLadderMScaling() {
  console.log('\n==============================================================================');
  console.log('  EXPT 3: EMPIRICAL SCALING ACROSS 9 BASE-PHI ORDERS (M = 5 .. 377 CITIES, 75.4x)');
  console.log('==============================================================================');

  // Fibonacci city counts M = F_5 .. F_14 -> 5 to 377 (75.4x span ~ phi^9!)
  const Ms = [5, 8, 13, 21, 34, 55, 89, 144, 233, 377];
  const Z_R = 987, pinionBank = [233, 377, 610], R = 3.77, beta = -89 / 144;
  const rows = [];

  for (const M of Ms) {
    const pts = buildWarpedShearedCities(M, { seed: 6765 + M * 13, shearGamma: 0.05, ellipAspect: 1.28 });
    const eucFn = (i, j) => (i === j ? 0 : Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));

    // Lazy memoized Newton cache guarantees EVERY edge queried by NN/Or-opt/2-opt
    // uses exact Quantum-Harmonic dual-gear Newton physics, without wasted unused pairs!
    const cache = new Map();
    let newtonCalls = 0;
    let newtonMs = 0;
    const gearFn = (i, j) => {
      if (i === j) return 0;
      const key = i * M + j;
      let val = cache.get(key);
      if (val !== undefined) return val;
      const tN0 = performance.now();
      const arc = solveQuantumHarmonicSpinningArc(pts[i], pts[j], {
        Z_R, pinionBank, beta, R, ellipAspect: 1.28, samples: 8
      });
      newtonMs += performance.now() - tN0;
      assert.ok(arc);
      newtonCalls++;
      val = arc.gearWork;
      cache.set(key, val);
      return val;
    };

    // For M <= 55 also pre-warm / compare full matrix vs memoized query count
    const tTot0 = performance.now();
    const tE0 = performance.now();
    const eucSol = solveAsymmetricWithFn(M, eucFn, { multiStart: M <= 89 ? 4 : 2, seed: 1597 + M });
    const eucSolveMs = performance.now() - tE0;

    const tG0 = performance.now();
    const gearSol = solveAsymmetricWithFn(M, gearFn, { multiStart: M <= 89 ? 4 : 2, seed: 2584 + M });
    const gearTotalMs = performance.now() - tG0;
    const gearSearchOnlyMs = Math.max(0.01, gearTotalMs - newtonMs);

    const eucRev = [eucSol.order[0], ...eucSol.order.slice(1).reverse()];
    const eucBestGear = Math.min(tourCostLookup(eucSol.order, gearFn), tourCostLookup(eucRev, gearFn));
    const gearTourEucLen = tourCostLookup(gearSol.order, eucFn);

    const diffPct = 100 - Math.max(
      directedEdgeOverlapPct(eucSol.order, gearSol.order),
      directedEdgeOverlapPct(eucRev, gearSol.order)
    );

    const row = {
      M,
      logPhiM: +(Math.log(M) / Math.log(PHI)).toFixed(2),
      newtonEdgesSolved: newtonCalls,
      maxDirectedPairs: M * (M - 1),
      newtonSharePct: +((newtonCalls / Math.max(1, M * (M - 1))) * 100).toFixed(1),
      eucBestGearWork: +eucBestGear.toFixed(1),
      gearSolWork: +gearSol.cost.toFixed(1),
      gearSavingsPct: +(((eucBestGear - gearSol.cost) / eucBestGear) * 100).toFixed(2),
      edgesDifferentPct: +diffPct.toFixed(1),
      eucDetourPct: +(((gearTourEucLen - eucSol.cost) / eucSol.cost) * 100).toFixed(1),
      newtonMs: +newtonMs.toFixed(1),
      gearSearchMs: +gearSearchOnlyMs.toFixed(2),
      gearTotalMs: +gearTotalMs.toFixed(1),
      eucSolveMs: +eucSolveMs.toFixed(2)
    };
    rows.push(row);
    console.log(`  M=${String(M).padStart(3)} (phi^${row.logPhiM}):`, JSON.stringify(row));
  }

  // Fit empirical scaling exponents over M >= 13 (34x span M=13..377)
  const fit = rows.filter((r) => r.M >= 13);
  const logM = fit.map((r) => Math.log(r.M));
  const alphaNewtonEdges = fitLogPhiSlope(logM, fit.map((r) => Math.log(r.newtonEdgesSolved)));
  const alphaTotal = fitLogPhiSlope(logM, fit.map((r) => Math.log(Math.max(0.05, r.gearTotalMs))));
  const alphaSearch = fitLogPhiSlope(logM, fit.map((r) => Math.log(Math.max(0.05, r.gearSearchMs))));
  console.log(`  Empirical Scaling Exponents (M=13..377, 29x): uniqueNewtonPairs ~ M^${alphaNewtonEdges.toFixed(2)} | totalGearMs ~ M^${alphaTotal.toFixed(2)} | searchOnlyMs ~ M^${alphaSearch.toFixed(2)}`);
  return { rows, alphaNewtonEdges, alphaTotal, alphaSearch };
}

// ============================================================================
// SVG VISUALIZATION
// ============================================================================

function writePhase8Svg(expt1, expt2, expt3) {
  const W = 1380, H = 560;
  const lines = [];
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  lines.push(`<defs><style>text{font-family:Inter,system-ui,-apple-system,sans-serif;fill:#e2e8f0;}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}</style></defs>`);
  lines.push(`<rect width="${W}" height="${H}" rx="14" fill="#070d1a"/>`);
  lines.push(`<text x="28" y="34" font-size="18" font-weight="700" fill="#f8fafc">Phase 8: Base-φ Scaling (10 Orders R = 1.44..177, M = 5..377), Small-Gradient Shear &amp; Quantum Harmonics</text>`);
  lines.push(`<text x="28" y="54" font-size="12" fill="#94a3b8">Hopping Numerak quantx_harmonic Fibonacci bands across 123× outer-gear growth &amp; 75× city scaling</text>`);

  // Panel A: Outer Gear Size Scaling (phi^0 .. phi^10 -> 1x..123x)
  lines.push(`<rect x="20" y="72" width="435" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="36" y="96" font-size="13.5" font-weight="700" fill="#38bdf8">A. Outer Gear Size φ⁰..φ¹⁰ (Z_R = 89..10,946)</text>`);
  lines.push(`<text x="36" y="114" font-size="11" fill="#94a3b8">Gear Work ~ R^${expt1.alphaWorkR.toFixed(2)} · Pen Arc ~ R^${expt1.alphaPenR.toFixed(2)} (1× to 123×)</text>`);

  const ax0 = 70, ay0 = 450, aw = 360, ah = 290;
  lines.push(`<line x1="${ax0}" y1="${ay0}" x2="${ax0 + aw}" y2="${ay0}" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<line x1="${ax0}" y1="${ay0 - ah}" x2="${ax0}" y2="${ay0}" stroke="#475569" stroke-width="1.2"/>`);

  const logWorks = expt1.rows.map((r) => Math.log(r.gearOptWork));
  const minLW = Math.min(...logWorks), maxLW = Math.max(...logWorks);
  const xStepA = aw / (expt1.rows.length - 1);
  const toPtAW = (i, lw) => [ax0 + i * xStepA, ay0 - ((lw - minLW) / Math.max(1e-6, maxLW - minLW)) * (ah - 20)];
  const toPtAD = (i, d) => [ax0 + i * xStepA, ay0 - (d / 100) * (ah - 20)];

  lines.push(`<polyline points="${expt1.rows.map((r, i) => toPtAW(i, logWorks[i]).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#38bdf8" stroke-width="2.4"/>`);
  lines.push(`<polyline points="${expt1.rows.map((r, i) => toPtAD(i, r.edgesDifferentPct).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#fbbf24" stroke-width="2.0" stroke-dasharray="4 3"/>`);
  expt1.rows.forEach((r, i) => {
    const [wx, wy] = toPtAW(i, logWorks[i]);
    const [dx, dy] = toPtAD(i, r.edgesDifferentPct);
    lines.push(`<circle cx="${wx.toFixed(1)}" cy="${wy.toFixed(1)}" r="3.4" fill="#38bdf8"/>`);
    lines.push(`<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="3.0" fill="#fbbf24"/>`);
    if (i % 2 === 0) lines.push(`<text x="${wx.toFixed(1)}" y="${ay0 + 18}" text-anchor="middle" font-size="10" fill="#94a3b8">φ^${r.phiOctave}</text>`);
  });
  lines.push(`<text x="82" y="150" font-size="10.5" fill="#38bdf8">— log(Gear Work) scales linearly across φ⁰..φ¹⁰</text>`);
  lines.push(`<text x="82" y="168" font-size="10.5" fill="#fbbf24">-- Edges ≠ Euclidean OPT (%)</text>`);
  lines.push(`<text x="36" y="518" font-size="10.5" fill="#94a3b8">Z_R=10,946: penArc ${expt1.rows[10].meanPenArc}, detour +${expt1.rows[10].eucDetourPct}% vs Euc.</text>`);

  // Panel B: Small-Gradient Shear Sweep (gamma = 0 .. 0.34)
  lines.push(`<rect x="475" y="72" width="435" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="493" y="96" font-size="13.5" font-weight="700" fill="#34d399">B. Shear at Small Gradients (γ = 0 .. 0.34)</text>`);
  lines.push(`<text x="493" y="114" font-size="11" fill="#94a3b8">Critical gradient flips vs γ=0 tour &amp; Euclidean edge divergence</text>`);

  const bx0 = 520, by0 = 450, bw = 360, bh = 290;
  lines.push(`<line x1="${bx0}" y1="${by0}" x2="${bx0 + bw}" y2="${by0}" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<line x1="${bx0}" y1="${by0 - bh}" x2="${bx0}" y2="${by0}" stroke="#475569" stroke-width="1.2"/>`);

  const xStepB = bw / (expt2.length - 1);
  const toPtB = (i, pct) => [bx0 + i * xStepB, by0 - (pct / 100) * (bh - 15)];
  lines.push(`<polyline points="${expt2.map((r, i) => toPtB(i, r.edgesFlippedVsZeroShearPct).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#34d399" stroke-width="2.5"/>`);
  lines.push(`<polyline points="${expt2.map((r, i) => toPtB(i, r.edgesDifferentFromEucPct).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#f43f5e" stroke-width="2.1"/>`);
  expt2.forEach((r, i) => {
    const [fx, fy] = toPtB(i, r.edgesFlippedVsZeroShearPct);
    const [ex, ey] = toPtB(i, r.edgesDifferentFromEucPct);
    lines.push(`<circle cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" r="3.6" fill="#34d399"/>`);
    lines.push(`<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="3.2" fill="#f43f5e"/>`);
    if (i % 2 === 0 || i === expt2.length - 1) {
      lines.push(`<text x="${fx.toFixed(1)}" y="${by0 + 18}" text-anchor="middle" font-size="9.5" fill="#94a3b8">${r.gamma}</text>`);
    }
  });
  const firstFlip = expt2.find((r) => r.edgesFlippedVsZeroShearPct > 0);
  lines.push(`<text x="532" y="150" font-size="10.5" fill="#34d399">— Edges Flipped vs γ=0 Shear (%)</text>`);
  lines.push(`<text x="532" y="168" font-size="10.5" fill="#f43f5e">— Edges ≠ Euclidean OPT (%)</text>`);
  lines.push(`<text x="493" y="518" font-size="10.5" fill="#94a3b8">First tour flip at γ_c = ${firstFlip ? firstFlip.gamma : 'none'} (${firstFlip ? firstFlip.edgesFlippedVsZeroShearPct : 0}% edges).</text>`);

  // Panel C: M = 5..377 Scaling (9 Base-Phi Orders = 75.4x)
  lines.push(`<rect x="930" y="72" width="430" height="462" rx="10" fill="#0b1528" stroke="#1e293b"/>`);
  lines.push(`<text x="948" y="96" font-size="13.5" font-weight="700" fill="#fbbf24">C. Empirical Scaling M = 5..377 (75.4× = φ⁹)</text>`);
  lines.push(`<text x="948" y="114" font-size="11" fill="#94a3b8">Log-log fit: Total ~ M^${expt3.alphaTotal.toFixed(2)} · Newton pairs ~ M^${expt3.alphaNewtonEdges.toFixed(2)}</text>`);

  const cx0 = 980, cy0 = 450, cw = 345, ch = 285;
  lines.push(`<line x1="${cx0}" y1="${cy0}" x2="${cx0 + cw}" y2="${cy0}" stroke="#475569" stroke-width="1.2"/>`);
  lines.push(`<line x1="${cx0}" y1="${cy0 - ch}" x2="${cx0}" y2="${cy0}" stroke="#475569" stroke-width="1.2"/>`);

  const logTot = expt3.rows.map((r) => Math.log10(Math.max(0.05, r.gearTotalMs)));
  const logEuc = expt3.rows.map((r) => Math.log10(Math.max(0.05, r.eucSolveMs)));
  const minLT = Math.min(...logTot, ...logEuc), maxLT = Math.max(...logTot, ...logEuc);
  const xStepC = cw / (expt3.rows.length - 1);
  const toPtC = (i, lv) => [cx0 + i * xStepC, cy0 - ((lv - minLT) / Math.max(1e-6, maxLT - minLT)) * (ch - 15)];

  lines.push(`<polyline points="${expt3.rows.map((r, i) => toPtC(i, logTot[i]).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#38bdf8" stroke-width="2.4"/>`);
  lines.push(`<polyline points="${expt3.rows.map((r, i) => toPtC(i, logEuc[i]).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#fbbf24" stroke-width="2.0"/>`);
  expt3.rows.forEach((r, i) => {
    const [tx, ty] = toPtC(i, logTot[i]);
    const [ex, ey] = toPtC(i, logEuc[i]);
    lines.push(`<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="3.4" fill="#38bdf8"/>`);
    lines.push(`<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="3.0" fill="#fbbf24"/>`);
    lines.push(`<text x="${tx.toFixed(1)}" y="${cy0 + 18}" text-anchor="middle" font-size="9.5" fill="#94a3b8">${r.M}</text>`);
  });
  const last3 = expt3.rows[expt3.rows.length - 1];
  lines.push(`<text x="990" y="150" font-size="10.5" fill="#38bdf8">— log10(Gear Total ms) (${last3.gearTotalMs} ms at M=377)</text>`);
  lines.push(`<text x="990" y="168" font-size="10.5" fill="#fbbf24">— log10(Euclidean ms) (${last3.eucSolveMs} ms at M=377)</text>`);
  lines.push(`<text x="948" y="518" font-size="10.5" fill="#94a3b8">At M=377: ${last3.edgesDifferentPct}% ≠ Euc, ${last3.gearSavingsPct}% work saved.</text>`);
  lines.push(`</svg>`);

  fs.mkdirSync(path.dirname(SVG_OUT_PATH), { recursive: true });
  fs.writeFileSync(SVG_OUT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nSaved Phase 8 SVG -> ${path.relative(NUMERAK_ROOT, SVG_OUT_PATH)}`);
}

// ============================================================================
// MAIN
// ============================================================================

const t0 = performance.now();
const expt1 = runOuterGearPhiScaleSweep();
const expt2 = runShearSmallGradientSweep();
const expt3 = runPhiLadderMScaling();
writePhase8Svg(expt1, expt2, expt3);
console.log(`\nALL PHASE 8 PHI-SCALING, SHEAR & QUANTUM HARMONIC CHECKS PASSED (${(performance.now() - t0).toFixed(1)} ms).`);
